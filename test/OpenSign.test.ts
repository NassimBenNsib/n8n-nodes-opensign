import {
	NodeApiError,
	NodeOperationError,
	type IExecuteFunctions,
	type JsonObject,
} from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { OpenSign } from '../nodes/OpenSign/OpenSign.node';

const node = {
	name: 'OpenSign',
	type: 'n8n-nodes-opensign.openSign',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};
const LIVE = 'https://app.opensignlabs.com/api/v1.1';
const PDF = Buffer.from('%PDF-1.7\nhello');

const httpError = (status: number, data: unknown) => async () => {
	const axiosError = Object.assign(new Error(`Request failed with status code ${status}`), {
		isAxiosError: true,
		response: { status, data },
	});
	throw new NodeApiError(node, axiosError as unknown as JsonObject);
};

type Request = (...args: unknown[]) => Promise<unknown>;

function run(
	params: Record<string, unknown>,
	request: Request,
	{
		continueOnFail = false,
		credentials = { environment: 'live', apiToken: 't' },
		download = async () => Buffer.from('signed') as unknown,
	} = {},
) {
	const http = vi.fn(request);
	const plain = vi.fn(download);
	const ctx = {
		getInputData: () => [{ json: {}, binary: { data: { data: '', mimeType: 'application/pdf' } } }],
		getNodeParameter: (name: string, _i: number, fallback?: unknown) => params[name] ?? fallback,
		getNode: () => node,
		getCredentials: async () => credentials,
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: http,
			httpRequest: plain,
			assertBinaryData: () => ({ mimeType: 'application/pdf' }),
			getBinaryDataBuffer: async () => PDF,
			prepareBinaryData: async (data: Buffer, fileName: string, mimeType: string) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
		},
	} as unknown as IExecuteFunctions;
	return { result: new OpenSign().execute.call(ctx), http, plain };
}

const out = async (result: Promise<unknown>) =>
	((await result) as Array<Array<{ json: unknown; binary?: unknown }>>)[0];
const jsonOf = async (result: Promise<unknown>) => (await out(result)).map((item) => item.json);
const call = (http: ReturnType<typeof vi.fn>, index = 0) =>
	http.mock.calls[index][1] as { method: string; url: string; body?: unknown; qs?: unknown };

const signer = {
	name: 'Joe Bee',
	email: 'joe@example.com',
	signaturePage: 1,
	signatureX: 244,
	signatureY: 71,
	signatureWidth: 150,
	signatureHeight: 50,
};
const create = {
	resource: 'document',
	operation: 'create',
	binaryPropertyName: 'data',
	title: 'Contract',
	signers: { signer: [signer] },
};

describe('OpenSign node: documents', () => {
	it('sends a PDF for signature', async () => {
		const { result, http } = run(create, async () => ({
			objectId: 'doc1',
			signurl: [{ email: 'joe@example.com', url: 'https://sign' }],
		}));
		expect(await jsonOf(result)).toEqual([
			{ objectId: 'doc1', signurl: [{ email: 'joe@example.com', url: 'https://sign' }] },
		]);
		expect(http.mock.calls[0][0]).toBe('openSignApi');
		expect(call(http)).toMatchObject({
			method: 'POST',
			url: `${LIVE}/createdocument`,
			body: {
				file: PDF.toString('base64'),
				title: 'Contract',
				signers: [{ name: 'Joe Bee', email: 'joe@example.com' }],
			},
		});
	});

	it('uses the sandbox or self-hosted address of the credential', async () => {
		const sandbox = run({ resource: 'account', operation: 'get' }, async () => ({}), {
			credentials: { environment: 'sandbox', apiToken: 't' },
		});
		await sandbox.result;
		expect(call(sandbox.http).url).toBe('https://sandbox.opensignlabs.com/api/v1.1/getuser');
		const own = run({ resource: 'account', operation: 'get' }, async () => ({}), {
			credentials: {
				environment: 'selfHosted',
				baseUrl: 'https://sign.example.com/api/v1.1/',
				apiToken: 't',
			},
		});
		await own.result;
		expect(call(own.http).url).toBe('https://sign.example.com/api/v1.1/getuser');
	});

	it('creates a draft', async () => {
		const { result, http } = run({ ...create, operation: 'createDraft' }, async () => ({
			document_id: 'd1',
			url: 'https://edit',
		}));
		expect(await jsonOf(result)).toEqual([{ document_id: 'd1', url: 'https://edit' }]);
		expect(call(http)).toMatchObject({ method: 'POST', url: `${LIVE}/draftdocument` });
	});

	it('creates a document from a template', async () => {
		const { result, http } = run(
			{
				resource: 'document',
				operation: 'createFromTemplate',
				templateId: 'tpl1',
				templateSigners: { signer: [{ role: 'Client', name: 'Joe', email: 'joe@example.com' }] },
				prefill: { field: [{ name: 'amount', response: '1200' }] },
				templateOptions: { title: 'Contract for Joe', sendEmail: false },
			},
			async () => ({ objectId: 'doc2' }),
		);
		expect(await jsonOf(result)).toEqual([{ objectId: 'doc2' }]);
		expect(call(http)).toEqual(
			expect.objectContaining({
				method: 'POST',
				url: `${LIVE}/createdocument/tpl1`,
				body: {
					title: 'Contract for Joe',
					signers: [{ role: 'Client', name: 'Joe', email: 'joe@example.com' }],
					prefill: { widgets: [{ name: 'amount', response: '1200' }] },
					send_email: false,
				},
			}),
		);
	});

	it('gets, revokes, deletes, reminds and lists signing links', async () => {
		const cases: Array<[Record<string, unknown>, string, string, unknown]> = [
			[{ operation: 'get' }, 'GET', '/document/doc1', undefined],
			[{ operation: 'delete' }, 'DELETE', '/document/doc1', undefined],
			[
				{ operation: 'revoke', revokeOptions: { reason: 'Wrong amount' } },
				'POST',
				'/document/doc1',
				{ reason: 'Wrong amount' },
			],
			[{ operation: 'revoke' }, 'POST', '/document/doc1', {}],
			[{ operation: 'getSigningLinks' }, 'GET', '/signinglinks/doc1', undefined],
			[
				{
					operation: 'resendEmail',
					email: 'joe@example.com',
					resendOptions: { emailSubject: 'Reminder' },
				},
				'POST',
				'/resendmail',
				{ document_id: 'doc1', email: 'joe@example.com', email_subject: 'Reminder' },
			],
		];
		for (const [params, method, path, body] of cases) {
			const { result, http } = run(
				{ resource: 'document', documentId: 'doc1', ...params },
				async () => ({ ok: true }),
			);
			expect(await jsonOf(result)).toEqual([{ ok: true }]);
			expect(call(http)).toMatchObject({ method, url: `${LIVE}${path}` });
			expect(call(http).body).toEqual(body);
		}
	});

	it('pages through documents of a status with limit and skip', async () => {
		const { result, http } = run(
			{ resource: 'document', operation: 'getMany', status: 'completed', returnAll: true },
			async (_n, options) => {
				const { skip } = (options as { qs: { skip: number } }).qs;
				return {
					result: Array.from({ length: skip === 0 ? 500 : 2 }, (_, k) => ({
						objectId: `d${skip + k}`,
					})),
				};
			},
		);
		expect(await jsonOf(result)).toHaveLength(502);
		expect(http.mock.calls.map((c) => (c[1] as { url: string; qs: unknown }).qs)).toEqual([
			{ limit: 500, skip: 0 },
			{ limit: 500, skip: 500 },
		]);
		expect(call(http).url).toBe(`${LIVE}/documentlist/completed`);
	});

	it('asks only for the limit', async () => {
		const { result, http } = run(
			{ resource: 'document', operation: 'getMany', status: 'draft', returnAll: false, limit: 3 },
			async () => ({
				result: [{ objectId: 'a' }, { objectId: 'b' }, { objectId: 'c' }],
			}),
		);
		expect(await jsonOf(result)).toHaveLength(3);
		expect(http).toHaveBeenCalledTimes(1);
		expect(call(http).qs).toEqual({ limit: 3, skip: 0 });
	});

	it('downloads the signed PDF or the certificate', async () => {
		const doc = {
			objectId: 'doc1',
			title: 'Contract',
			status: 'completed',
			file: 'https://files.example/signed.pdf',
			certificate: 'https://files.example/cert.pdf',
		};
		const file = run(
			{
				resource: 'document',
				operation: 'download',
				documentId: 'doc1',
				downloadWhat: 'file',
				outputBinaryPropertyName: 'pdf',
			},
			async () => doc,
		);
		const [item] = await out(file.result);
		expect(file.plain.mock.calls[0][0]).toMatchObject({
			method: 'GET',
			url: 'https://files.example/signed.pdf',
			encoding: 'arraybuffer',
		});
		expect(item.json).toEqual(doc);
		expect(item.binary).toEqual({
			pdf: {
				data: Buffer.from('signed').toString('base64'),
				fileName: 'Contract.pdf',
				mimeType: 'application/pdf',
			},
		});

		const cert = run(
			{
				resource: 'document',
				operation: 'download',
				documentId: 'doc1',
				downloadWhat: 'certificate',
				outputBinaryPropertyName: 'pdf',
			},
			async () => doc,
		);
		const [certItem] = await out(cert.result);
		expect(cert.plain.mock.calls[0][0]).toMatchObject({ url: 'https://files.example/cert.pdf' });
		expect((certItem.binary as { pdf: { fileName: string } }).pdf.fileName).toBe(
			'Contract - certificate.pdf',
		);
	});

	it('explains when the certificate does not exist yet', async () => {
		const { result, plain } = run(
			{
				resource: 'document',
				operation: 'download',
				documentId: 'doc1',
				downloadWhat: 'certificate',
				outputBinaryPropertyName: 'data',
			},
			async () => ({
				objectId: 'doc1',
				status: 'in-progress',
				file: 'https://files.example/a.pdf',
			}),
		);
		await expect(result).rejects.toThrow(/certificate.*completed/);
		expect(plain).not.toHaveBeenCalled();
	});

	it('stops on invalid input before calling OpenSign', async () => {
		const { result, http } = run(
			{ ...create, signers: { signer: [{ ...signer, email: 'nope' }] } },
			async () => ({}),
		);
		await expect(result).rejects.toThrow(NodeOperationError);
		await expect(result).rejects.toThrow(/signer 1.*email/);
		expect(http).not.toHaveBeenCalled();

		const bad = run(
			{ resource: 'document', operation: 'get', documentId: '../webhook' },
			async () => ({}),
		);
		await expect(bad.result).rejects.toThrow(/document ID/);
		expect(bad.http).not.toHaveBeenCalled();
	});

	it("shows OpenSign's message, with a hint for a wrong token", async () => {
		const { result } = run(
			{ resource: 'account', operation: 'get' },
			httpError(405, { error: 'Invalid API token!' }),
		);
		await expect(result).rejects.toThrow('OpenSign: Invalid API token!');
		await expect(result).rejects.toMatchObject({
			httpCode: '405',
			description: expect.stringMatching(/live or sandbox/),
		});

		const missing = run(
			{ resource: 'document', operation: 'get', documentId: 'x1' },
			httpError(404, { error: 'Document not found!' }),
		);
		await expect(missing.result).rejects.toMatchObject({
			message: 'OpenSign: Document not found!',
			httpCode: '404',
			description: null,
		});
	});

	it('keeps going with continue on fail', async () => {
		const { result } = run(
			{ resource: 'document', operation: 'get', documentId: 'x1' },
			httpError(404, { error: 'Document not found!' }),
			{
				continueOnFail: true,
			},
		);
		expect(await jsonOf(result)).toEqual([{ error: 'OpenSign: Document not found!' }]);
	});
});

describe('OpenSign node: templates, contacts and account', () => {
	it('maps each operation to its endpoint', async () => {
		const cases: Array<[Record<string, unknown>, string, string, unknown]> = [
			[
				{ resource: 'template', operation: 'get', templateId: 'tpl1' },
				'GET',
				'/template/tpl1',
				undefined,
			],
			[{ resource: 'contact', operation: 'get', contactId: 'c1' }, 'GET', '/contact/c1', undefined],
			[
				{ resource: 'contact', operation: 'delete', contactId: 'c1' },
				'DELETE',
				'/contact/c1',
				undefined,
			],
			[
				{
					resource: 'contact',
					operation: 'create',
					name: ' Joe ',
					email: 'joe@example.com',
					contactFields: { jobTitle: 'Dev', phone: '123' },
				},
				'POST',
				'/createcontact',
				{ name: 'Joe', email: 'joe@example.com', job_title: 'Dev', phone: '123' },
			],
			[{ resource: 'account', operation: 'get' }, 'GET', '/getuser', undefined],
			[{ resource: 'account', operation: 'getCredits' }, 'GET', '/getcredits', undefined],
		];
		for (const [params, method, path, body] of cases) {
			const { result, http } = run(params, async () => ({ objectId: 'x' }));
			expect(await jsonOf(result)).toEqual([{ objectId: 'x' }]);
			expect(call(http)).toMatchObject({ method, url: `${LIVE}${path}` });
			expect(call(http).body).toEqual(body);
		}
	});

	it('lists templates and contacts', async () => {
		for (const [resource, path] of [
			['template', '/templatelist'],
			['contact', '/contactlist'],
		]) {
			const { result, http } = run(
				{ resource, operation: 'getMany', returnAll: false, limit: 2 },
				async () => ({ result: [{ objectId: 'a' }] }),
			);
			expect(await jsonOf(result)).toEqual([{ objectId: 'a' }]);
			expect(call(http)).toMatchObject({ url: `${LIVE}${path}`, qs: { limit: 2, skip: 0 } });
		}
	});

	it('refuses an invalid contact email before calling OpenSign', async () => {
		const { result, http } = run(
			{ resource: 'contact', operation: 'create', name: 'Joe', email: 'joe' },
			async () => ({}),
		);
		await expect(result).rejects.toThrow(/email/);
		expect(http).not.toHaveBeenCalled();
	});
});
