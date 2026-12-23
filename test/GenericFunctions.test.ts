import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	apiBaseUrl,
	buildDocumentBody,
	buildTemplateDocumentBody,
	errorMessage,
	idPath,
	signatureIsValid,
	tokenMatches,
	withToken,
} from '../nodes/OpenSign/GenericFunctions';

const PDF = Buffer.from('%PDF-1.7\n...');

const signer = {
	name: ' Joe Bee ',
	email: 'joe@example.com',
	signaturePage: 2,
	signatureX: 244,
	signatureY: 71,
	signatureWidth: 150,
	signatureHeight: 50,
};

describe('apiBaseUrl', () => {
	it('picks the live, sandbox or self-hosted address', () => {
		expect(apiBaseUrl({ environment: 'live' })).toBe('https://app.opensignlabs.com/api/v1.1');
		expect(apiBaseUrl({ environment: 'sandbox' })).toBe(
			'https://sandbox.opensignlabs.com/api/v1.1',
		);
		expect(
			apiBaseUrl({ environment: 'selfHosted', baseUrl: ' https://sign.example.com/api/v1.1/ ' }),
		).toBe('https://sign.example.com/api/v1.1');
	});

	it('rejects a self-hosted address that is not http(s)', () => {
		expect(() => apiBaseUrl({ environment: 'selfHosted', baseUrl: 'sign.example.com' })).toThrow(
			/API URL/,
		);
		expect(() => apiBaseUrl({ environment: 'selfHosted', baseUrl: '' })).toThrow(/API URL/);
	});
});

describe('idPath', () => {
	it('accepts OpenSign object IDs and rejects anything that could change the path', () => {
		expect(idPath('/document', ' FGik23bhUJ ', 'document ID')).toBe('/document/FGik23bhUJ');
		expect(() => idPath('/document', '', 'document ID')).toThrow(/document ID/);
		expect(() => idPath('/document', '../webhook', 'document ID')).toThrow(/document ID/);
		expect(() => idPath('/document', 'a b', 'document ID')).toThrow(/document ID/);
	});
});

describe('buildDocumentBody', () => {
	it('sends the PDF as base64 with one signature box per signer', () => {
		expect(
			buildDocumentBody({
				file: PDF,
				title: ' Contract ',
				signers: { signer: [signer] },
				options: {},
			}),
		).toEqual({
			file: PDF.toString('base64'),
			title: 'Contract',
			signers: [
				{
					name: 'Joe Bee',
					email: 'joe@example.com',
					widgets: [{ type: 'signature', page: 2, x: 244, y: 71, w: 150, h: 50 }],
				},
			],
		});
	});

	it('uses the fields JSON instead of the signature box when given', () => {
		const widgets = [
			{ type: 'date', page: 1, x: 1, y: 2, w: 3, h: 4, options: { format: 'dd-mm-yyyy' } },
		];
		const body = buildDocumentBody({
			file: PDF,
			title: 'Contract',
			signers: {
				signer: [
					{
						...signer,
						role: 'CEO',
						phone: '123',
						company: 'ACME',
						jobTitle: 'Boss',
						widgetsJson: JSON.stringify(widgets),
					},
				],
			},
			options: {},
		});
		expect(body.signers).toEqual([
			{
				name: 'Joe Bee',
				email: 'joe@example.com',
				role: 'CEO',
				phone: '123',
				company: 'ACME',
				job_title: 'Boss',
				widgets,
			},
		]);
	});

	it('maps every option', () => {
		const body = buildDocumentBody({
			file: PDF,
			title: 'Contract',
			signers: { signer: [signer] },
			options: {
				note: 'Please sign',
				description: 'Q4',
				timeToCompleteDays: 15,
				sendEmail: false,
				emailSubject: 'Sign {{document_title}}',
				emailBody: '<p>Hi</p>',
				sendInOrder: false,
				enableOTP: true,
				enableTour: true,
				redirectUrl: 'https://example.com/done',
				senderName: 'ACME',
				senderEmail: 'hello@acme.example',
				allowModifications: true,
				autoReminder: true,
				remindOnceInEvery: 3,
				mergeCertificate: true,
				notifyOnSignatures: true,
				bcc: 'a@example.com, b@example.com',
				folderId: 'f1',
				penColors: ['blue', 'black'],
				prefillJson:
					'[{"type":"textbox","page":1,"x":1,"y":2,"w":3,"h":4,"options":{"name":"t","response":"joe"}}]',
			},
		});
		expect(body).toMatchObject({
			note: 'Please sign',
			description: 'Q4',
			timeToCompleteDays: 15,
			send_email: false,
			email_subject: 'Sign {{document_title}}',
			email_body: '<p>Hi</p>',
			sendInOrder: false,
			enableOTP: true,
			enableTour: true,
			redirect_url: 'https://example.com/done',
			sender_name: 'ACME',
			sender_email: 'hello@acme.example',
			allow_modifications: true,
			auto_reminder: true,
			remind_once_in_every: 3,
			merge_certificate: true,
			notify_on_signatures: true,
			bcc: ['a@example.com', 'b@example.com'],
			folderId: 'f1',
			pen_colors: ['blue', 'black'],
			prefill: {
				widgets: [
					{
						type: 'textbox',
						page: 1,
						x: 1,
						y: 2,
						w: 3,
						h: 4,
						options: { name: 't', response: 'joe' },
					},
				],
			},
		});
	});

	it('refuses a file that is not a PDF', () => {
		expect(() =>
			buildDocumentBody({
				file: Buffer.from('hello'),
				title: 'x',
				signers: { signer: [signer] },
				options: {},
			}),
		).toThrow(/PDF/);
	});

	it('names the signer and field that are wrong', () => {
		const build =
			(s: object, options = {}) =>
			() =>
				buildDocumentBody({ file: PDF, title: 'x', signers: { signer: [s] }, options });
		expect(() => buildDocumentBody({ file: PDF, title: 'x', signers: {}, options: {} })).toThrow(
			/at least one signer/,
		);
		expect(build({ ...signer, email: 'nope' })).toThrow(/signer 1.*email/);
		expect(build({ ...signer, name: '' })).toThrow(/signer 1.*name/);
		expect(build({ ...signer, widgetsJson: '{' })).toThrow(/signer 1.*fields.*JSON/);
		expect(build({ ...signer, widgetsJson: '[{"type":"signature","page":1}]' })).toThrow(
			/signer 1.*field 1.*x/,
		);
		expect(build({ ...signer, signaturePage: 0 })).toThrow(/signer 1.*page/);
		expect(build(signer, { redirectUrl: 'example.com' })).toThrow(/redirect URL/);
		expect(build(signer, { bcc: 'a@example.com, nope' })).toThrow(/BCC/);
		expect(build(signer, { timeToCompleteDays: 1.5 })).toThrow(/days to complete/);
		expect(() =>
			buildDocumentBody({ file: PDF, title: ' ', signers: { signer: [signer] }, options: {} }),
		).toThrow(/title/);
	});
});

describe('buildTemplateDocumentBody', () => {
	it('fills the template roles and prefilled fields', () => {
		expect(
			buildTemplateDocumentBody({
				title: '',
				signers: {
					signer: [{ role: ' Client ', name: 'Joe', email: 'joe@example.com', phone: '' }],
				},
				prefill: { field: [{ name: 'amount', response: '1200' }] },
				options: { sendEmail: true, timeToCompleteDays: 0 },
			}),
		).toEqual({
			signers: [{ role: 'Client', name: 'Joe', email: 'joe@example.com' }],
			prefill: { widgets: [{ name: 'amount', response: '1200' }] },
			send_email: true,
			timeToCompleteDays: 0,
		});
	});

	it('sends JSON array values as arrays, for checkboxes', () => {
		const body = buildTemplateDocumentBody({
			signers: { signer: [{ role: 'Client', name: 'Joe', email: 'joe@example.com' }] },
			prefill: {
				field: [
					{ name: 'colors', response: '["red","blue"]' },
					{ name: 'note', response: '[draft' },
				],
			},
			options: {},
		});
		expect(body.prefill).toEqual({
			widgets: [
				{ name: 'colors', response: ['red', 'blue'] },
				{ name: 'note', response: '[draft' },
			],
		});
	});

	it('allows a reminder interval of 0 to switch the template reminders off', () => {
		const body = buildTemplateDocumentBody({
			signers: { signer: [{ role: 'Client', name: 'Joe', email: 'joe@example.com' }] },
			options: { remindOnceInEvery: 0 },
		});
		expect(body.remind_once_in_every).toBe(0);
	});

	it('needs a role for every signer', () => {
		expect(() =>
			buildTemplateDocumentBody({
				signers: { signer: [{ name: 'Joe', email: 'joe@example.com' }] },
				options: {},
			}),
		).toThrow(/signer 1.*role/);
	});
});

describe('errorMessage', () => {
	it("reads OpenSign's error text", () => {
		expect(errorMessage({ error: 'Invalid API token!' })).toBe('OpenSign: Invalid API token!');
		expect(errorMessage({ message: 'Something went wrong' })).toBe(
			'OpenSign: Something went wrong',
		);
		expect(errorMessage('Document not found!')).toBe('OpenSign: Document not found!');
		expect(errorMessage({})).toBeUndefined();
		expect(errorMessage('<html>bad gateway</html>')).toBeUndefined();
	});
});

describe('webhook checks', () => {
	const secret = 'k'.repeat(64);
	const body = { event: 'created', objectId: 'SBEbnHwfrN', signers: [{ name: 'Peter Mark' }] };
	const raw = Buffer.from(JSON.stringify(body, null, 2));
	const sign = (data: string) => createHmac('sha256', secret).update(data).digest('hex');

	it('accepts a signature of the raw body or of the JSON OpenSign stringified', () => {
		expect(signatureIsValid(raw, body, sign(raw.toString()), secret)).toBe(true);
		expect(signatureIsValid(raw, body, sign(JSON.stringify(body)), secret)).toBe(true);
	});

	it('rejects a wrong, missing or malformed signature', () => {
		expect(signatureIsValid(raw, body, sign('other'), secret)).toBe(false);
		expect(signatureIsValid(raw, body, undefined, secret)).toBe(false);
		expect(signatureIsValid(raw, body, 'xyz', secret)).toBe(false);
		expect(signatureIsValid(raw, body, sign(raw.toString()), '')).toBe(false);
	});

	it('compares URL tokens safely', () => {
		expect(tokenMatches('abc123', 'abc123')).toBe(true);
		expect(tokenMatches('abc123', 'abc124')).toBe(false);
		expect(tokenMatches(undefined, 'abc123')).toBe(false);
		expect(tokenMatches('abc123', '')).toBe(false);
	});

	it('adds the token to the webhook URL', () => {
		expect(withToken('https://n8n.example/webhook/x/webhook', 'tok')).toBe(
			'https://n8n.example/webhook/x/webhook?token=tok',
		);
		expect(withToken('https://n8n.example/webhook/x?a=1', 'tok')).toBe(
			'https://n8n.example/webhook/x?a=1&token=tok',
		);
	});
});
