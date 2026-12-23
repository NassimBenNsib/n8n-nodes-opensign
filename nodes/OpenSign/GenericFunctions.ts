import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IDataObject } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'openSignApi';
export const LIVE_URL = 'https://app.opensignlabs.com/api/v1.1';
export const SANDBOX_URL = 'https://sandbox.opensignlabs.com/api/v1.1';
export const DOCUMENT_STATUSES = [
	'draft',
	'inprogress',
	'completed',
	'expired',
	'declined',
] as const;
export const WEBHOOK_EVENTS = [
	'created',
	'viewed',
	'signed',
	'completed',
	'declined',
	'revoked',
] as const;
/** OpenSign returns at most this many entries per list call. */
export const PAGE_SIZE = 500;

export type SignerInput = {
	name?: string;
	email?: string;
	phone?: string;
	role?: string;
	company?: string;
	jobTitle?: string;
	signaturePage?: number;
	signatureX?: number;
	signatureY?: number;
	signatureWidth?: number;
	signatureHeight?: number;
	widgetsJson?: string;
};

export type DocumentOptions = {
	note?: string;
	description?: string;
	timeToCompleteDays?: number;
	sendEmail?: boolean;
	emailSubject?: string;
	emailBody?: string;
	sendInOrder?: boolean;
	enableOTP?: boolean;
	enableTour?: boolean;
	redirectUrl?: string;
	senderName?: string;
	senderEmail?: string;
	allowModifications?: boolean;
	autoReminder?: boolean;
	remindOnceInEvery?: number;
	mergeCertificate?: boolean;
	notifyOnSignatures?: boolean;
	bcc?: string;
	folderId?: string;
	penColors?: string[];
	prefillJson?: string;
};

function fail(message: string): never {
	throw new Error(`OpenSign: ${message}`);
}

function text(value: unknown): string {
	return String(value ?? '').trim();
}

function isObject(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasValue(value: unknown): boolean {
	return value !== undefined && value !== null && String(value).trim() !== '';
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The API address for the credential's environment, without a trailing slash. */
export function apiBaseUrl(credentials: IDataObject): string {
	if (credentials.environment === 'sandbox') return SANDBOX_URL;
	if (credentials.environment !== 'selfHosted') return LIVE_URL;
	const url = text(credentials.baseUrl).replace(/\/+$/, '');
	if (!/^https?:\/\/[^\s/]+/i.test(url))
		fail('the self-hosted API URL must start with http:// or https://');
	return url;
}

/** `prefix/id` for an OpenSign object ID (letters, digits, - and _ only). */
export function idPath(prefix: string, id: unknown, label: string): string {
	const value = text(id);
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) fail(`${label} is missing or invalid`);
	return `${prefix}/${value}`;
}

function parseJsonArray(value: string, label: string): IDataObject[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		return fail(`${label} is not valid JSON`);
	}
	if (!Array.isArray(parsed) || !parsed.every(isObject))
		fail(`${label} must be a JSON array of objects`);
	return parsed as IDataObject[];
}

/** Placed fields: each needs a type and numeric page, x, y, w and h. */
function checkWidgets(widgets: IDataObject[], label: string): IDataObject[] {
	widgets.forEach((widget, index) => {
		if (text(widget.type) === '') fail(`${label}, field ${index + 1}: type is required`);
		for (const key of ['page', 'x', 'y', 'w', 'h']) {
			if (typeof widget[key] !== 'number' || !Number.isFinite(widget[key])) {
				fail(`${label}, field ${index + 1}: ${key} must be a number`);
			}
		}
	});
	return widgets;
}

function positive(value: unknown, label: string, fallback: number): number {
	const number = hasValue(value) ? Number(value) : fallback;
	if (!Number.isFinite(number) || number <= 0) fail(`${label} must be more than 0`);
	return number;
}

function wholeDays(value: unknown, label: string, min: number): number {
	const number = Number(value);
	if (!Number.isInteger(number) || number < min)
		fail(`${label} must be a whole number of at least ${min}`);
	return number;
}

function signerBase(input: SignerInput, label: string, needsRole: boolean): IDataObject {
	const signer: IDataObject = {};
	const role = text(input.role);
	if (needsRole && role === '')
		fail(`${label}: role is required (the role name used in the template)`);
	if (role !== '') signer.role = role;
	const name = text(input.name);
	if (name === '') fail(`${label}: name is required`);
	signer.name = name;
	const email = text(input.email);
	if (!EMAIL.test(email)) fail(`${label}: email "${email}" is not a valid email address`);
	signer.email = email;
	if (text(input.phone) !== '') signer.phone = text(input.phone);
	if (text(input.company) !== '') signer.company = text(input.company);
	if (text(input.jobTitle) !== '') signer.job_title = text(input.jobTitle);
	return signer;
}

function signerList(signers: { signer?: SignerInput[] } | undefined): SignerInput[] {
	const list = signers?.signer ?? [];
	if (list.length === 0) fail('add at least one signer');
	return list;
}

function documentSettings(options: DocumentOptions, minDays: number): IDataObject {
	// Templates accept 0 as an override for both (the docs say so); new files need 1 or more.
	const body: IDataObject = {};
	const strings: Array<[keyof DocumentOptions, string]> = [
		['note', 'note'],
		['description', 'description'],
		['emailSubject', 'email_subject'],
		['emailBody', 'email_body'],
		['senderName', 'sender_name'],
		['folderId', 'folderId'],
	];
	for (const [option, key] of strings)
		if (text(options[option]) !== '') body[key] = text(options[option]);
	const flags: Array<[keyof DocumentOptions, string]> = [
		['sendEmail', 'send_email'],
		['sendInOrder', 'sendInOrder'],
		['enableOTP', 'enableOTP'],
		['enableTour', 'enableTour'],
		['allowModifications', 'allow_modifications'],
		['autoReminder', 'auto_reminder'],
		['mergeCertificate', 'merge_certificate'],
		['notifyOnSignatures', 'notify_on_signatures'],
	];
	for (const [option, key] of flags)
		if (typeof options[option] === 'boolean') body[key] = options[option];
	if (hasValue(options.timeToCompleteDays)) {
		body.timeToCompleteDays = wholeDays(options.timeToCompleteDays, 'days to complete', minDays);
	}
	if (hasValue(options.remindOnceInEvery)) {
		body.remind_once_in_every = wholeDays(
			options.remindOnceInEvery,
			'reminder interval (days)',
			Math.max(minDays, 0),
		);
	}
	if (hasValue(options.redirectUrl)) {
		const url = text(options.redirectUrl);
		if (!/^https?:\/\/\S+$/i.test(url)) fail('redirect URL must start with http:// or https://');
		body.redirect_url = url;
	}
	if (hasValue(options.senderEmail)) {
		const email = text(options.senderEmail);
		if (!EMAIL.test(email)) fail(`sender email "${email}" is not a valid email address`);
		body.sender_email = email;
	}
	if (hasValue(options.bcc)) {
		const list = text(options.bcc)
			.split(/[,;\s]+/)
			.filter(Boolean);
		const wrong = list.find((email) => !EMAIL.test(email));
		if (wrong !== undefined) fail(`BCC "${wrong}" is not a valid email address`);
		body.bcc = list;
	}
	if (Array.isArray(options.penColors) && options.penColors.length > 0)
		body.pen_colors = options.penColors;
	return body;
}

/** Body of Create Document and Draft Document: a PDF plus signers with placed fields. */
export function buildDocumentBody(input: {
	file: Buffer;
	title: unknown;
	signers: { signer?: SignerInput[] };
	options: DocumentOptions;
}): IDataObject {
	if (input.file.subarray(0, 5).toString('latin1') !== '%PDF-') fail('the file is not a PDF');
	const title = text(input.title);
	if (title === '') fail('title is required');
	const signers = signerList(input.signers).map((raw, index) => {
		const label = `signer ${index + 1}`;
		const signer = signerBase(raw, label, false);
		if (text(raw.widgetsJson) !== '') {
			signer.widgets = checkWidgets(
				parseJsonArray(text(raw.widgetsJson), `${label} fields`),
				label,
			);
		} else {
			const page = Number(raw.signaturePage ?? 1);
			if (!Number.isInteger(page) || page < 1) fail(`${label}: signature page must be 1 or more`);
			const x = Number(raw.signatureX ?? 0);
			const y = Number(raw.signatureY ?? 0);
			if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0)
				fail(`${label}: signature position must be 0 or more`);
			signer.widgets = [
				{
					type: 'signature',
					page,
					x,
					y,
					w: positive(raw.signatureWidth, `${label}: signature width`, 150),
					h: positive(raw.signatureHeight, `${label}: signature height`, 50),
				},
			];
		}
		return signer;
	});
	const body: IDataObject = {
		file: input.file.toString('base64'),
		title,
		signers,
		...documentSettings(input.options, 1),
	};
	if (text(input.options.prefillJson) !== '') {
		body.prefill = {
			widgets: checkWidgets(
				parseJsonArray(text(input.options.prefillJson), 'prefill fields'),
				'prefill',
			),
		};
	}
	return body;
}

/** A prefill value; a JSON array (checkbox choices) is sent as an array. */
function prefillValue(value: unknown): string | unknown[] {
	const raw = String(value ?? '');
	if (raw.trim().startsWith('[')) {
		try {
			const parsed: unknown = JSON.parse(raw);
			if (Array.isArray(parsed)) return parsed;
		} catch {
			// Not JSON: send the text as typed.
		}
	}
	return raw;
}

/** Body of Create Document from Template: signers matched to the template's roles. */
export function buildTemplateDocumentBody(input: {
	title?: unknown;
	signers: { signer?: SignerInput[] };
	prefill?: { field?: Array<{ name?: string; response?: string }> };
	options: DocumentOptions;
}): IDataObject {
	const body: IDataObject = {};
	if (text(input.title) !== '') body.title = text(input.title);
	body.signers = signerList(input.signers).map((raw, index) =>
		signerBase(raw, `signer ${index + 1}`, true),
	);
	const fields = (input.prefill?.field ?? []).filter((field) => text(field.name) !== '');
	if (fields.length > 0) {
		body.prefill = {
			widgets: fields.map((field) => ({
				name: text(field.name),
				response: prefillValue(field.response),
			})),
		};
	}
	// For a template, 0 days is a valid override (the docs say so).
	return { ...body, ...documentSettings(input.options, 0) };
}

/** OpenSign's error text from an error body ({ error } or { message }, sometimes plain text). */
export function errorMessage(body: unknown): string | undefined {
	if (typeof body === 'string') {
		const trimmed = body.trim();
		if (trimmed === '' || trimmed.startsWith('<')) return undefined;
		try {
			return errorMessage(JSON.parse(trimmed));
		} catch {
			return trimmed.length <= 300 ? `OpenSign: ${trimmed}` : undefined;
		}
	}
	if (!isObject(body)) return undefined;
	const message = text(body.error) || text(body.message);
	return message === '' ? undefined : `OpenSign: ${message}`;
}

type ErrorLike = {
	response?: { data?: unknown; status?: unknown };
	error?: unknown;
	cause?: unknown;
	httpCode?: unknown;
};

/** The body carried by an error thrown from an n8n HTTP helper, if any. */
export function errorBody(error: unknown): unknown {
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
		const candidate = current as ErrorLike;
		if (candidate.response?.data !== undefined) return candidate.response.data;
		if (
			candidate.error !== undefined &&
			(typeof candidate.error === 'string' || isObject(candidate.error))
		) {
			if (errorMessage(candidate.error) !== undefined) return candidate.error;
		}
		current = candidate.cause;
	}
	return undefined;
}

/** The HTTP status of an error thrown from an n8n HTTP helper, if any. */
export function errorStatus(error: unknown): number | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
		const candidate = current as ErrorLike;
		const status = Number(candidate.httpCode ?? candidate.response?.status);
		if (Number.isInteger(status) && status > 0) return status;
		current = candidate.cause;
	}
	return undefined;
}

function hexEqual(expected: string, received: string): boolean {
	return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
}

/**
 * Checks `x-webhook-signature`: hex HMAC-SHA256 with the webhook security key.
 * OpenSign signs JSON.stringify(payload), which is usually the raw body; both are tried.
 */
export function signatureIsValid(
	raw: Buffer | undefined,
	body: unknown,
	header: unknown,
	secret: string,
): boolean {
	const received = text(Array.isArray(header) ? header[0] : header).toLowerCase();
	if (secret === '' || !/^[0-9a-f]{64}$/.test(received)) return false;
	const candidates: string[] = [];
	if (raw && raw.length > 0) candidates.push(raw.toString('utf8'));
	if (body !== undefined) candidates.push(JSON.stringify(body));
	return candidates.some((data) =>
		hexEqual(createHmac('sha256', secret).update(data).digest('hex'), received),
	);
}

/** Constant-time comparison of the URL token. */
export function tokenMatches(received: unknown, expected: string): boolean {
	const value = text(Array.isArray(received) ? received[0] : received);
	if (value === '' || expected === '') return false;
	const a = Buffer.from(value);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

export function withToken(url: string, token: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}token=${token}`;
}

/** A URL without its query string, so a stranger's token is never shown. */
export function withoutQuery(url: string): string {
	return url.split('?')[0];
}

/** A trimmed, valid email address. */
export function emailParam(value: unknown, label: string): string {
	const email = text(value);
	if (!EMAIL.test(email)) fail(`${label} "${email}" is not a valid email address`);
	return email;
}

/** Body of Create Contact. */
export function buildContactBody(input: {
	name?: unknown;
	email?: unknown;
	fields?: { phone?: string; company?: string; jobTitle?: string };
}): IDataObject {
	return signerBase(
		{ name: text(input.name), email: text(input.email), ...(input.fields ?? {}) },
		'contact',
		false,
	);
}

/** The download address of a document's PDF or certificate, as OpenSign returned it. */
export function fileUrl(document: IDataObject, what: 'file' | 'certificate'): string {
	const url = text(document[what]);
	if (what === 'certificate' && url === '') {
		fail(
			`this document has no completion certificate yet; it is created once the document is completed (status: ${text(document.status) || 'unknown'})`,
		);
	}
	if (!/^https?:\/\/\S+$/i.test(url))
		fail('OpenSign did not return a download link for this document');
	return url;
}

/** A safe file name from a document title. */
export function fileName(title: unknown, what: 'file' | 'certificate'): string {
	const printable = [...text(title)].filter((char) => char.charCodeAt(0) >= 32).join('');
	const base =
		printable
			.replace(/[\\/:*?"<>|]+/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 150) || 'document';
	return what === 'certificate' ? `${base} - certificate.pdf` : `${base}.pdf`;
}

/** protocol://host/path of a URL, lower-case host, no trailing slash, no query. */
export function normalizedAddress(url: string): string {
	try {
		const parsed = new URL(url);
		return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`;
	} catch {
		return withoutQuery(url).replace(/\/+$/, '');
	}
}

export function sameAddress(a: string, b: string): boolean {
	return a !== '' && b !== '' && normalizedAddress(a) === normalizedAddress(b);
}

/** Whether two webhook URLs belong to the same n8n node (its test and production URLs). */
export function sameNode(a: string, b: string): boolean {
	const production = (url: string) => normalizedAddress(url).replace('/webhook-test/', '/webhook/');
	return a !== '' && b !== '' && production(a) === production(b);
}

/** The token query parameter of a registered URL, or ''. */
export function tokenOf(url: string): string {
	try {
		return new URL(url).searchParams.get('token') ?? '';
	} catch {
		return '';
	}
}
