import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';
import { LIVE_URL, SANDBOX_URL } from '../nodes/OpenSign/GenericFunctions';

export class OpenSignApi implements ICredentialType {
	name = 'openSignApi';

	displayName = 'OpenSign API';

	icon: Icon = {
		light: 'file:../nodes/OpenSign/opensign.svg',
		dark: 'file:../nodes/OpenSign/opensign.dark.svg',
	};

	documentationUrl =
		'https://github.com/NassimBenNsib/n8n-nodes-opensign?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Environment',
			name: 'environment',
			type: 'options',
			options: [
				{ name: 'Live (app.opensignlabs.com)', value: 'live' },
				{ name: 'Sandbox (sandbox.opensignlabs.com)', value: 'sandbox' },
				{ name: 'Self-Hosted', value: 'selfHosted' },
			],
			default: 'live',
			description: 'Live and sandbox tokens are different: use the token made for this environment',
		},
		{
			displayName: 'API URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'https://sign.example.com/api/v1.1',
			required: true,
			displayOptions: { show: { environment: ['selfHosted'] } },
			description:
				'Address of your OpenSign API, including the version path. The API needs a paid self-hosted plan.',
		},
		{
			displayName: 'API Token',
			name: 'apiToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'In OpenSign, open Settings → API Token and generate a live or sandbox token',
		},
		{
			displayName: 'Webhook Security Key',
			name: 'webhookSecret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'Optional, for the OpenSign Trigger. In OpenSign, open Settings → Webhook, click Enable Authentication and Generate, then paste the key here so the trigger checks every call.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-token': '={{$credentials.apiToken.trim()}}',
				Accept: 'application/json',
			},
		},
	};

	// Reads the account. OpenSign answers a wrong token with HTTP 405 "Invalid API token!".
	test: ICredentialTestRequest = {
		request: {
			baseURL: `={{$credentials.environment === "sandbox" ? "${SANDBOX_URL}" : $credentials.environment === "selfHosted" ? $credentials.baseUrl.trim().replace(/\\/+$/, "") : "${LIVE_URL}"}}`,
			url: '/getuser',
			method: 'GET',
		},
	};
}
