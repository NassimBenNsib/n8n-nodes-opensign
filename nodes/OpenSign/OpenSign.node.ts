import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { properties } from './descriptions';
import {
	buildContactBody,
	buildDocumentBody,
	buildTemplateDocumentBody,
	CREDENTIAL_NAME,
	emailParam,
	fileName,
	fileUrl,
	idPath,
	type DocumentOptions,
	type SignerInput,
} from './GenericFunctions';
import { openSignList, openSignRequest } from './transport';

function asObject(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

const LISTS: Record<string, string> = { template: '/templatelist', contact: '/contactlist' };

export class OpenSign implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'OpenSign',
		name: 'openSign',
		icon: { light: 'file:opensign.svg', dark: 'file:opensign.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send documents for e-signature with OpenSign (unofficial)',
		defaults: { name: 'OpenSign' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL_NAME, required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			// Input mistakes become NodeOperationErrors that point at the item.
			const local = <T>(work: () => T): T => {
				try {
					return work();
				} catch (error) {
					throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
				}
			};
			const param = <T = unknown>(name: string, fallback?: unknown) =>
				this.getNodeParameter(name, i, fallback) as T;
			const many = () => ({
				returnAll: param<boolean>('returnAll', false),
				limit: param<number>('limit', 50),
			});

			try {
				const resource = param<string>('resource');
				const operation = param<string>('operation');
				let output: IDataObject | IDataObject[] = {};
				let binary: INodeExecutionData['binary'];

				if (resource === 'document' && (operation === 'create' || operation === 'createDraft')) {
					const property = param<string>('binaryPropertyName', 'data');
					this.helpers.assertBinaryData(i, property);
					const file = await this.helpers.getBinaryDataBuffer(i, property);
					const body = local(() =>
						buildDocumentBody({
							file,
							title: param('title'),
							signers: param<{ signer?: SignerInput[] }>('signers', {}),
							options: param<DocumentOptions>('options', {}),
						}),
					);
					output = asObject(
						await openSignRequest.call(
							this,
							'POST',
							operation === 'create' ? '/createdocument' : '/draftdocument',
							body,
						),
					);
				} else if (resource === 'document' && operation === 'createFromTemplate') {
					const path = local(() => idPath('/createdocument', param('templateId'), 'template ID'));
					const options = param<DocumentOptions & { title?: string }>('templateOptions', {});
					const body = local(() =>
						buildTemplateDocumentBody({
							title: options.title,
							signers: param<{ signer?: SignerInput[] }>('templateSigners', {}),
							prefill: param('prefill', {}),
							options,
						}),
					);
					output = asObject(await openSignRequest.call(this, 'POST', path, body));
				} else if (resource === 'document' && operation === 'getMany') {
					const status = local(() => idPath('/documentlist', param('status'), 'status'));
					output = await openSignList.call(this, status, many());
				} else if (resource === 'document') {
					const id = param('documentId');
					const document = local(() => idPath('/document', id, 'document ID'));
					if (operation === 'get') {
						output = asObject(await openSignRequest.call(this, 'GET', document));
					} else if (operation === 'delete') {
						output = asObject(await openSignRequest.call(this, 'DELETE', document));
					} else if (operation === 'revoke') {
						const { reason } = param<{ reason?: string }>('revokeOptions', {});
						output = asObject(
							await openSignRequest.call(this, 'POST', document, reason ? { reason } : {}),
						);
					} else if (operation === 'getSigningLinks') {
						output = asObject(
							await openSignRequest.call(
								this,
								'GET',
								local(() => idPath('/signinglinks', id, 'document ID')),
							),
						);
					} else if (operation === 'resendEmail') {
						const body = local(() => {
							const email = emailParam(param('email'), 'signer email');
							const extra = param<{ emailSubject?: string; emailBody?: string }>(
								'resendOptions',
								{},
							);
							const request: IDataObject = { document_id: document.split('/').pop(), email };
							if (extra.emailSubject) request.email_subject = extra.emailSubject;
							if (extra.emailBody) request.email_body = extra.emailBody;
							return request;
						});
						output = asObject(await openSignRequest.call(this, 'POST', '/resendmail', body));
					} else if (operation === 'download') {
						const what = param<'file' | 'certificate'>('downloadWhat', 'file');
						const details = asObject(await openSignRequest.call(this, 'GET', document));
						const url = local(() => fileUrl(details, what));
						const data = (await this.helpers.httpRequest({
							method: 'GET',
							url,
							encoding: 'arraybuffer',
							json: false,
						})) as ArrayBuffer;
						const property = param<string>('outputBinaryPropertyName', 'data');
						binary = {
							[property]: await this.helpers.prepareBinaryData(
								Buffer.from(data),
								fileName(details.title, what),
								'application/pdf',
							),
						};
						output = details;
					}
				} else if (resource === 'template' && operation === 'get') {
					output = asObject(
						await openSignRequest.call(
							this,
							'GET',
							local(() => idPath('/template', param('templateId'), 'template ID')),
						),
					);
				} else if (resource === 'contact' && operation === 'get') {
					output = asObject(
						await openSignRequest.call(
							this,
							'GET',
							local(() => idPath('/contact', param('contactId'), 'contact ID')),
						),
					);
				} else if (resource === 'contact' && operation === 'delete') {
					output = asObject(
						await openSignRequest.call(
							this,
							'DELETE',
							local(() => idPath('/contact', param('contactId'), 'contact ID')),
						),
					);
				} else if (resource === 'contact' && operation === 'create') {
					const body = local(() =>
						buildContactBody({
							name: param('name'),
							email: param('email'),
							fields: param('contactFields', {}),
						}),
					);
					output = asObject(await openSignRequest.call(this, 'POST', '/createcontact', body));
				} else if (operation === 'getMany' && LISTS[resource]) {
					output = await openSignList.call(this, LISTS[resource], many());
				} else if (resource === 'account') {
					output = asObject(
						await openSignRequest.call(
							this,
							'GET',
							operation === 'getCredits' ? '/getcredits' : '/getuser',
						),
					);
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unsupported operation: ${resource} ${operation}`,
						{ itemIndex: i },
					);
				}

				const list = Array.isArray(output) ? output : [output];
				for (const json of list)
					returnData.push({ json, ...(binary ? { binary } : {}), pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					const failure = error as { message: string; description?: string | null };
					const json: IDataObject = { error: failure.message };
					if (failure.description) json.description = failure.description;
					returnData.push({ json, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					error.context.itemIndex = i;
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [returnData];
	}
}
