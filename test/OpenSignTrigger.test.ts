import { createHmac } from 'node:crypto';
import {
	NodeApiError,
	type IDataObject,
	type IHookFunctions,
	type IWebhookFunctions,
	type JsonObject,
} from 'n8n-workflow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenSignTrigger } from '../nodes/OpenSignTrigger/OpenSignTrigger.node';

const node = {
	name: 'OpenSign Trigger',
	type: 'n8n-nodes-opensign.openSignTrigger',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};
const B = 'https://app.opensignlabs.com/api/v1.1';
const URL = 'https://n8n.example/webhook/abc/webhook';
const TEST_URL = 'https://n8n.example/webhook-test/abc/webhook';
const TOKEN = 't'.repeat(48);
const EVENTS = ['created', 'viewed', 'signed', 'completed', 'declined', 'revoked'];

const httpError = (status: number, data: unknown) => async () => {
	const axiosError = Object.assign(new Error('fail'), {
		isAxiosError: true,
		response: { status, data },
	});
	throw new NodeApiError(node, axiosError as unknown as JsonObject);
};

let staticData: IDataObject;

/** A fake OpenSign account: one webhook slot. */
function account(
	slot: { url?: string },
	fail: { method?: string; error?: () => Promise<never> } = {},
) {
	return async (_name: unknown, options: unknown) => {
		const { method, body } = options as { method: string; body?: { url: string } };
		if (fail.method === method && fail.error) return await fail.error();
		if (method === 'GET') return slot.url === undefined ? {} : { webhook: slot.url };
		if (method === 'POST') {
			slot.url = body!.url;
			return { result: 'Webhook updated successfully!' };
		}
		if (slot.url === undefined) return await httpError(404, { error: 'Webhook not found!' })();
		slot.url = undefined;
		return { result: 'Webhook deleted successfully!' };
	};
}

function hook(
	request: (...args: unknown[]) => Promise<unknown>,
	{ url = URL, replaceExisting = false } = {},
) {
	const http = vi.fn(request);
	const ctx = {
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => url,
		getNodeParameter: (name: string) =>
			name === 'options' ? { replaceExisting } : name === 'events' ? EVENTS : undefined,
		getNode: () => node,
		getCredentials: async () => ({ environment: 'live', apiToken: 'x' }),
		logger: { warn: vi.fn() },
		helpers: { httpRequestWithAuthentication: http },
	} as unknown as IHookFunctions;
	return { ctx, http, methods: new OpenSignTrigger().webhookMethods.default };
}

const stored = (registered = `${URL}?token=${TOKEN}`, token = TOKEN) => ({
	webhooks: { [URL]: { registered, token } },
});

describe('OpenSignTrigger webhook setup', () => {
	beforeEach(() => {
		staticData = {};
	});

	it('registers its URL with a random token when the account has no webhook', async () => {
		const slot: { url?: string } = {};
		const { ctx, http, methods } = hook(account(slot));
		await expect(methods.create.call(ctx)).resolves.toBe(true);
		expect(slot.url).toMatch(new RegExp(`^${URL}\\?token=[0-9a-f]{48}$`));
		const post = http.mock.calls.find(([, o]) => (o as { method: string }).method === 'POST')![1];
		expect(post).toMatchObject({ url: `${B}/webhook`, body: { url: slot.url } });
		const token = slot.url!.split('token=')[1];
		expect(staticData).toEqual({ webhooks: { [URL]: { registered: slot.url, token } } });
	});

	it('replaces an old webhook of its own URL', async () => {
		const slot = { url: `${URL}?token=old` };
		const { ctx, methods } = hook(account(slot));
		await expect(methods.create.call(ctx)).resolves.toBe(true);
		expect(slot.url).not.toBe(`${URL}?token=old`);
	});

	it("refuses to take another app's webhook, without showing its token", async () => {
		const slot = { url: 'https://crm.example/opensign/webhook/secret-token?key=abc' };
		const { ctx, http, methods } = hook(account(slot));
		const failure = methods.create.call(ctx);
		await expect(failure).rejects.toThrow(/already sends its webhook/);
		await expect(failure).rejects.toMatchObject({
			description: expect.stringContaining('https://crm.example/opensign/webhook/secret-token'),
		});
		await expect(failure).rejects.not.toMatchObject({
			description: expect.stringContaining('key=abc'),
		});
		expect(slot.url).toBe('https://crm.example/opensign/webhook/secret-token?key=abc');
		expect(http.mock.calls.every(([, o]) => (o as { method: string }).method === 'GET')).toBe(true);
	});

	it('takes the slot with Replace Existing Webhook on, and says so in the log', async () => {
		const slot = { url: 'https://crm.example/hook' };
		const { ctx, methods } = hook(account(slot), { replaceExisting: true });
		await expect(methods.create.call(ctx)).resolves.toBe(true);
		expect(slot.url).toMatch(/^https:\/\/n8n\.example\/webhook\/abc\/webhook\?token=/);
		expect(ctx.logger.warn).toHaveBeenCalledWith(
			expect.stringContaining('https://crm.example/hook'),
		);
	});

	it('does not let a test listen take the production webhook', async () => {
		staticData = stored();
		const slot = { url: `${URL}?token=${TOKEN}` };
		const test = hook(account(slot), { url: TEST_URL });
		await expect(test.methods.checkExists.call(test.ctx)).resolves.toBe(false);
		await expect(test.methods.create.call(test.ctx)).rejects.toThrow(/workflow is active/);
		expect(slot.url).toBe(`${URL}?token=${TOKEN}`);
		expect(staticData).toEqual(stored());
	});

	it('never lets a test listen replace its own active production webhook, even with Replace on', async () => {
		staticData = stored();
		const slot = { url: `${URL}?token=${TOKEN}` };
		const test = hook(account(slot), { url: TEST_URL, replaceExisting: true });
		await expect(test.methods.create.call(test.ctx)).rejects.toThrow(/workflow is active/);
		expect(slot.url).toBe(`${URL}?token=${TOKEN}`);
	});

	it('recognises its webhook when OpenSign returns the URL normalised', async () => {
		staticData = stored();
		const echoed = `https://N8N.example/webhook/abc/webhook/?token=${TOKEN}`;
		const exists = hook(account({ url: echoed }));
		await expect(exists.methods.checkExists.call(exists.ctx)).resolves.toBe(true);

		const slot = { url: echoed as string | undefined };
		const removal = hook(account(slot));
		await expect(removal.methods.delete.call(removal.ctx)).resolves.toBe(true);
		expect(slot.url).toBeUndefined();
	});

	it('removes a webhook of its own URL even when the registration was forgotten', async () => {
		const slot = { url: `${URL}?token=lost` as string | undefined };
		const { ctx, methods } = hook(account(slot));
		await expect(methods.delete.call(ctx)).resolves.toBe(true);
		expect(slot.url).toBeUndefined();
	});

	it('starts over when the token in the account is not the remembered one', async () => {
		staticData = stored();
		const { ctx, methods } = hook(account({ url: `${URL}?token=other` }));
		await expect(methods.checkExists.call(ctx)).resolves.toBe(false);
	});

	it('exists while the account still points at its registration', async () => {
		staticData = stored();
		const { ctx, methods } = hook(account({ url: `${URL}?token=${TOKEN}` }));
		await expect(methods.checkExists.call(ctx)).resolves.toBe(true);
	});

	it('starts over when the account points elsewhere or has no webhook', async () => {
		staticData = stored();
		const moved = hook(account({ url: 'https://crm.example/hook' }));
		await expect(moved.methods.checkExists.call(moved.ctx)).resolves.toBe(false);
		expect(staticData).toEqual({ webhooks: {} });

		staticData = stored();
		const none = hook(account({}));
		await expect(none.methods.checkExists.call(none.ctx)).resolves.toBe(false);

		staticData = stored();
		const gone = hook(httpError(404, { error: 'User not found!' }));
		await expect(gone.methods.checkExists.call(gone.ctx)).resolves.toBe(false);
	});

	it('does not exist without a remembered registration', async () => {
		const { ctx, http, methods } = hook(account({}));
		await expect(methods.checkExists.call(ctx)).resolves.toBe(false);
		expect(http).not.toHaveBeenCalled();
	});

	it('removes only its own webhook', async () => {
		staticData = stored();
		const mine = { url: `${URL}?token=${TOKEN}` as string | undefined };
		const own = hook(account(mine));
		await expect(own.methods.delete.call(own.ctx)).resolves.toBe(true);
		expect(mine.url).toBeUndefined();
		expect(staticData).toEqual({ webhooks: {} });

		staticData = stored();
		const other = { url: 'https://crm.example/hook' };
		const foreign = hook(account(other));
		await expect(foreign.methods.delete.call(foreign.ctx)).resolves.toBe(true);
		expect(other.url).toBe('https://crm.example/hook');
		expect(
			foreign.http.mock.calls.every(([, o]) => (o as { method: string }).method === 'GET'),
		).toBe(true);
	});

	it('reports a failed removal', async () => {
		staticData = stored();
		const { ctx, methods } = hook(
			account(
				{ url: `${URL}?token=${TOKEN}` },
				{ method: 'DELETE', error: httpError(500, { error: 'Something went wrong' }) },
			),
		);
		await expect(methods.delete.call(ctx)).resolves.toBe(false);
	});
});

describe('OpenSignTrigger webhook calls', () => {
	let res: { status: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
	beforeEach(() => {
		staticData = stored();
		res = { status: vi.fn(), end: vi.fn() };
		res.status.mockReturnValue(res);
	});

	const completed = {
		event: 'completed',
		type: 'request-sign',
		objectId: 'kpeg6Q2rO7',
		file: 'https://files.example/signed.pdf',
		certificate: 'https://files.example/cert.pdf',
		name: 'Sample Test Doc',
		signers: [{ name: 'Peter Mark', email: 'peter@example.com' }],
		completedAt: 'Fri, 16 May 2025 16:18:35 GMT+5:30',
	};
	const KEY = 'k'.repeat(64);
	const sign = (raw: string, key = KEY) => createHmac('sha256', key).update(raw).digest('hex');

	function call(
		body: unknown,
		{
			token = TOKEN as string | null,
			signature,
			webhookSecret = '',
			events = EVENTS,
			includeDocument = false,
			lookup = async () => ({ objectId: 'kpeg6Q2rO7', status: 'completed' }) as unknown,
		}: {
			token?: string | null;
			signature?: string;
			webhookSecret?: string;
			events?: string[];
			includeDocument?: boolean;
			lookup?: () => Promise<unknown>;
		} = {},
	) {
		const raw = JSON.stringify(body);
		const http = vi.fn(lookup);
		const logger = { warn: vi.fn() };
		const ctx = {
			getWorkflowStaticData: () => staticData,
			getRequestObject: () => ({
				rawBody: Buffer.from(raw),
				body,
				query: token === null ? {} : { token },
				headers: signature === undefined ? {} : { 'x-webhook-signature': signature },
			}),
			getResponseObject: () => res,
			getNodeParameter: (name: string) =>
				name === 'events' ? events : name === 'options' ? { includeDocument } : undefined,
			getNode: () => node,
			getCredentials: async () => ({ environment: 'live', apiToken: 'x', webhookSecret }),
			logger,
			helpers: {
				httpRequestWithAuthentication: http,
				returnJsonArray: (data: object | object[]) =>
					(Array.isArray(data) ? data : [data]).map((json) => ({ json })),
			},
		} as unknown as IWebhookFunctions;
		return { result: new OpenSignTrigger().webhook.call(ctx), http, raw, logger };
	}

	const expectAnswered = (data: Awaited<ReturnType<typeof call>['result']>, code: number) => {
		expect(res.status).toHaveBeenCalledWith(code);
		expect(data.noWebhookResponse).toBe(true);
		expect(data.workflowData).toBeUndefined();
	};

	it('starts the workflow for a call with the right token', async () => {
		const data = await call(completed).result;
		expect(data.workflowData?.[0][0].json).toEqual(completed);
	});

	it('rejects a missing or wrong token with 401', async () => {
		expectAnswered(await call(completed, { token: null }).result, 401);
		expectAnswered(await call(completed, { token: 'x'.repeat(48) }).result, 401);
		staticData = {};
		expectAnswered(await call(completed).result, 401);
	});

	it('checks the signature when the credential has a security key', async () => {
		const missing = call(completed, { webhookSecret: KEY });
		expectAnswered(await missing.result, 401);
		expect(missing.logger.warn).toHaveBeenCalledWith(
			expect.stringMatching(/no x-webhook-signature/),
		);
		const wrong = call(completed, { webhookSecret: KEY, signature: sign('other') });
		expectAnswered(await wrong.result, 401);
		expect(wrong.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/does not match/));
		const signed = await call(completed, {
			webhookSecret: KEY,
			signature: sign(JSON.stringify(completed)),
		}).result;
		expect(signed.workflowData?.[0][0].json).toMatchObject({ event: 'completed' });
	});

	it('ignores events that were not selected and bodies without an event', async () => {
		expectAnswered(await call(completed, { events: ['signed'] }).result, 200);
		expectAnswered(await call({ hello: 1 }).result, 200);
		expectAnswered(await call('not json').result, 200);
	});

	it('adds the document when asked', async () => {
		const { result, http } = call(completed, { includeDocument: true });
		const data = await result;
		expect(http.mock.calls[0][1]).toMatchObject({ method: 'GET', url: `${B}/document/kpeg6Q2rO7` });
		expect(data.workflowData?.[0][0].json).toMatchObject({
			event: 'completed',
			document: { objectId: 'kpeg6Q2rO7', status: 'completed' },
		});
	});

	it('still starts the workflow when the document cannot be fetched', async () => {
		const failed = await call(completed, {
			includeDocument: true,
			lookup: httpError(404, { error: 'Document not found!' }),
		}).result;
		expect(failed.workflowData?.[0][0].json).toMatchObject({
			document: null,
			document_error: 'OpenSign: Document not found!',
		});

		const { result, http } = call(
			{ ...completed, objectId: '../webhook' },
			{ includeDocument: true },
		);
		expect((await result).workflowData?.[0][0].json).toMatchObject({
			document: null,
			document_error: expect.stringMatching(/document ID/),
		});
		expect(http).not.toHaveBeenCalled();
	});
});
