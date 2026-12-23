import { randomBytes } from 'node:crypto';
import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type JsonObject,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import {
	CREDENTIAL_NAME,
	errorStatus,
	idPath,
	sameAddress,
	sameNode,
	signatureIsValid,
	tokenOf,
	tokenMatches,
	withoutQuery,
	withToken,
} from '../OpenSign/GenericFunctions';
import { openSignRequest } from '../OpenSign/transport';

interface Registration {
	/** The exact URL given to OpenSign, token included. */
	registered: string;
	token: string;
}

function asObject(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

/** This node's registrations, by n8n webhook URL (test and production apart). */
function registrations(data: IDataObject): Record<string, Registration> {
	if (typeof data.webhooks !== 'object' || data.webhooks === null || Array.isArray(data.webhooks))
		data.webhooks = {};
	return data.webhooks as unknown as Record<string, Registration>;
}

/** The account's webhook URL, or '' when none is set. */
async function currentWebhook(this: IHookFunctions): Promise<string> {
	try {
		return String(
			asObject(await openSignRequest.call(this, 'GET', '/webhook')).webhook ?? '',
		).trim();
	} catch (error) {
		// 404 is documented as "User not found!"; a create then fails clearly at the POST.
		if (errorStatus(error) === 404) return '';
		// openSignRequest throws NodeApiError, which this hands back unchanged.
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

export class OpenSignTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'OpenSign Trigger',
		name: 'openSignTrigger',
		icon: { light: 'file:opensign.svg', dark: 'file:opensign.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description:
			'Starts the workflow when an OpenSign document is created, viewed, signed, completed, declined or revoked (unofficial)',
		defaults: { name: 'OpenSign Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL_NAME, required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName:
					'OpenSign has one webhook per account. This trigger registers itself there when the workflow is activated, and will not replace a webhook another app uses unless you turn on Replace Existing Webhook.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: [
					{ name: 'Document Completed', value: 'completed', description: 'Everyone signed' },
					{ name: 'Document Created', value: 'created' },
					{ name: 'Document Declined', value: 'declined' },
					{
						name: 'Document Revoked',
						value: 'revoked',
						description:
							"OpenSign's docs do not confirm this event name; a revoke may arrive as Document Declined",
					},
					{ name: 'Document Signed', value: 'signed', description: 'One signer signed' },
					{ name: 'Document Viewed', value: 'viewed', description: 'A signer opened the document' },
				],
				default: ['completed', 'declined', 'signed'],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Include Document Details',
						name: 'includeDocument',
						type: 'boolean',
						default: false,
						description:
							'Whether to fetch the document (status, signers, audit trail) and add it as "document". Uses one API call per event.',
					},
					{
						displayName: 'Replace Existing Webhook',
						name: 'replaceExisting',
						type: 'boolean',
						default: false,
						description:
							"Whether to take over the account's webhook even when another app or workflow uses it. That app then stops receiving OpenSign events.",
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') ?? '';
				const saved = registrations(this.getWorkflowStaticData('node'));
				if (!saved[url]) return false;
				const current = await currentWebhook.call(this);
				// OpenSign may echo the URL normalised, so compare the address and the token.
				if (sameAddress(current, url) && tokenMatches(tokenOf(current), saved[url].token))
					return true;
				delete saved[url];
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') ?? '';
				const { replaceExisting = false } = this.getNodeParameter('options', {}) as {
					replaceExisting?: boolean;
				};
				const current = await currentWebhook.call(this);
				// An old registration of this same URL (with a lost token) is ours to replace.
				if (current !== '' && !sameAddress(current, url)) {
					if (sameNode(current, url)) {
						// Test and production URLs of this node: replacing would cut off the active workflow.
						throw new NodeOperationError(
							this.getNode(),
							'This workflow is active and already uses the OpenSign webhook',
							{
								description:
									'OpenSign allows one webhook per account. Deactivate the workflow to listen for a test event, or test with the sandbox.',
							},
						);
					}
					if (!replaceExisting) {
						throw new NodeOperationError(
							this.getNode(),
							'This OpenSign account already sends its webhook to another address',
							{
								description: `OpenSign allows one webhook per account, and it is set to ${withoutQuery(current)}. To use this workflow instead, turn on Options → Replace Existing Webhook (the other address then stops receiving events), or use another OpenSign account or the sandbox.`,
							},
						);
					}
					this.logger.warn(
						`OpenSign: replacing the account's webhook ${withoutQuery(current)} with this workflow's`,
					);
				}
				const token = randomBytes(24).toString('hex');
				const registered = withToken(url, token);
				await openSignRequest.call(this, 'POST', '/webhook', { url: registered });
				registrations(this.getWorkflowStaticData('node'))[url] = { registered, token };
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') ?? '';
				const saved = registrations(this.getWorkflowStaticData('node'));
				try {
					// Only a webhook pointing at this node's URL is removed, never another app's.
					if (sameAddress(await currentWebhook.call(this), url)) {
						await openSignRequest.call(this, 'DELETE', '/webhook');
					}
				} catch (error) {
					if (errorStatus(error) !== 404) return false;
				}
				delete saved[url];
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const answer = (code: number): IWebhookResponseData => {
			res.status(code).end();
			return { noWebhookResponse: true };
		};

		const saved = Object.values(registrations(this.getWorkflowStaticData('node')));
		const query = asObject(req.query);
		if (!saved.some((registration) => tokenMatches(query.token, registration.token)))
			return answer(401);

		const credentials = await this.getCredentials(CREDENTIAL_NAME);
		const secret = String(credentials.webhookSecret ?? '').trim();
		if (secret !== '') {
			const header = req.headers?.['x-webhook-signature'];
			if (!signatureIsValid(req.rawBody, req.body, header, secret)) {
				// Logged, so a key that no longer matches (for example regenerated in OpenSign) is visible.
				this.logger.warn(
					header
						? 'OpenSign Trigger: refused a call whose x-webhook-signature does not match the Webhook Security Key'
						: 'OpenSign Trigger: refused a call with no x-webhook-signature header; turn on authentication for the webhook in OpenSign or clear the Webhook Security Key',
				);
				return answer(401);
			}
		}

		const body = asObject(req.body);
		const events = this.getNodeParameter('events', []) as string[];
		if (typeof body.event !== 'string' || !events.includes(body.event)) return answer(200);

		const item: IDataObject = { ...body };
		const { includeDocument = false } = this.getNodeParameter('options', {}) as {
			includeDocument?: boolean;
		};
		if (includeDocument) {
			try {
				item.document = asObject(
					await openSignRequest.call(
						this,
						'GET',
						idPath('/document', body.objectId, 'document ID'),
					),
				);
			} catch (error) {
				item.document = null;
				item.document_error = (error as Error).message;
			}
		}
		return { workflowData: [this.helpers.returnJsonArray([item])] };
	}
}
