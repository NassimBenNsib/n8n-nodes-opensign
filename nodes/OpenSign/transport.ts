import {
	NodeApiError,
	type IDataObject,
	type IExecuteFunctions,
	type IHookFunctions,
	type IHttpRequestMethods,
	type IWebhookFunctions,
	type JsonObject,
} from 'n8n-workflow';
import {
	apiBaseUrl,
	CREDENTIAL_NAME,
	errorBody,
	errorMessage,
	errorStatus,
	PAGE_SIZE,
} from './GenericFunctions';

type Context = IExecuteFunctions | IWebhookFunctions | IHookFunctions;

/**
 * Calls OpenSign with the credential's token. A refused request throws a
 * NodeApiError carrying OpenSign's own message and the HTTP status as httpCode.
 */
export async function openSignRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<unknown> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const baseUrl = apiBaseUrl(credentials);
	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, {
			method,
			url: `${baseUrl}${path}`,
			body,
			qs,
			json: true,
		});
	} catch (error) {
		const response = errorBody(error);
		const message = errorMessage(response);
		if (message === undefined) throw new NodeApiError(this.getNode(), error as JsonObject);
		const status = errorStatus(error);
		// Built from OpenSign's body: re-wrapping the caught NodeApiError would hand
		// back the original and drop this message.
		const apiError = new NodeApiError(
			this.getNode(),
			(typeof response === 'string' ? { error: response } : response) as JsonObject,
			{
				message,
				description:
					status === 405
						? 'Check the API token, and that it belongs to the selected environment (live or sandbox).'
						: undefined,
				httpCode: status === undefined ? undefined : String(status),
			},
		);
		// Without a description NodeApiError repeats OpenSign's message there.
		if (status !== 405) apiError.description = null;
		throw apiError;
	}
}

/** Reads a list endpoint ({ result: [...] }) with limit/skip until it has `limit` entries (or all). */
export async function openSignList(
	this: IExecuteFunctions,
	path: string,
	options: { returnAll: boolean; limit: number },
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	for (let skip = 0; ;) {
		const wanted = options.returnAll
			? PAGE_SIZE
			: Math.min(PAGE_SIZE, options.limit - results.length);
		const response = (await openSignRequest.call(this, 'GET', path, undefined, {
			limit: wanted,
			skip,
		})) as IDataObject;
		const page = Array.isArray(response?.result) ? (response.result as IDataObject[]) : [];
		results.push(...page);
		skip += page.length;
		if (!options.returnAll && results.length >= options.limit)
			return results.slice(0, options.limit);
		if (page.length < wanted) return results;
	}
}
