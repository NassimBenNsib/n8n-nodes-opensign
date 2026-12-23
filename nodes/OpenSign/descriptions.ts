import type { INodeProperties } from 'n8n-workflow';

const show = (resource: string, operation: string[]) => ({
	show: { resource: [resource], operation },
});

function returnAllAndLimit(resource: string, operation: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			displayOptions: show(resource, [operation]),
			default: false,
			description: 'Whether to return all results or only up to a given limit',
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			displayOptions: {
				show: { resource: [resource], operation: [operation], returnAll: [false] },
			},
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
		},
	];
}

function idField(
	resource: string,
	operation: string[],
	name: string,
	displayName: string,
	description: string,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(resource, operation),
		description,
	};
}

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Account', value: 'account' },
		{ name: 'Contact', value: 'contact' },
		{ name: 'Document', value: 'document' },
		{ name: 'Template', value: 'template' },
	],
	default: 'document',
};

const signerIdentity: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description: 'Full name of the signer',
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
	},
	{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
	{ displayName: 'Company', name: 'company', type: 'string', default: '' },
	{ displayName: 'Job Title', name: 'jobTitle', type: 'string', default: '' },
];
/** Settings shared by every way of sending a document. */
/** Settings shared by every way of sending; templates accept 0 days as an override. */
const documentSettings = (minDays: number): INodeProperties[] => [
	{
		displayName: 'Allow Modifications',
		name: 'allowModifications',
		type: 'boolean',
		default: false,
		description:
			'Whether signers may add their own signatures, initials, stamps or text on top of the document',
	},
	{
		displayName: 'Auto Reminder',
		name: 'autoReminder',
		type: 'boolean',
		default: false,
		description: 'Whether OpenSign reminds signers who have not signed yet',
	},
	{
		displayName: 'BCC',
		name: 'bcc',
		type: 'string',
		default: '',
		placeholder: 'boss@example.com, archive@example.com',
		description: 'Emails, separated by commas, that get a notice once the document is completed',
	},
	{
		displayName: 'Days to Complete',
		name: 'timeToCompleteDays',
		type: 'number',
		typeOptions: { minValue: minDays },
		default: 15,
		description: 'After this many days the document expires',
	},
	{
		displayName: 'Email Body',
		name: 'emailBody',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description:
			'HTML. Variables like {{receiver_name}} and {{signing_url}} are filled in by OpenSign.',
	},
	{
		displayName: 'Email Subject',
		name: 'emailSubject',
		type: 'string',
		default: '',
		placeholder: '{{sender_name}} has requested you to sign {{document_title}}',
	},
	{
		displayName: 'Enable OTP',
		name: 'enableOTP',
		type: 'boolean',
		default: false,
		description: 'Whether signers must enter a code sent by email before signing',
	},
	{
		displayName: 'Enable Tour',
		name: 'enableTour',
		type: 'boolean',
		default: false,
		description: 'Whether signers see a guided tour while signing',
	},
	{
		displayName: 'Folder ID',
		name: 'folderId',
		type: 'string',
		default: '',
		description: 'OpenSign folder to put the document in',
	},
	{
		displayName: 'Merge Certificate',
		name: 'mergeCertificate',
		type: 'boolean',
		default: false,
		description:
			'Whether to add the completion certificate to the signed PDF instead of a separate file',
	},
	{
		displayName: 'Notify on Signatures',
		name: 'notifyOnSignatures',
		type: 'boolean',
		default: false,
		description: 'Whether you get an email each time a signer signs',
	},
	{
		displayName: 'Pen Colors',
		name: 'penColors',
		type: 'multiOptions',
		options: [
			{ name: 'Black', value: 'black' },
			{ name: 'Blue', value: 'blue' },
			{ name: 'Red', value: 'red' },
		],
		default: [],
		description: 'Colors signers can sign with',
	},
	{
		displayName: 'Redirect URL',
		name: 'redirectUrl',
		type: 'string',
		default: '',
		description: 'Where signers go after signing',
	},
	{
		displayName: 'Reminder Interval (Days)',
		name: 'remindOnceInEvery',
		type: 'number',
		typeOptions: { minValue: minDays },
		default: 5,
		description: 'Days between reminders, with Auto Reminder on',
	},
	{
		displayName: 'Send Email',
		name: 'sendEmail',
		type: 'boolean',
		default: true,
		description:
			'Whether OpenSign emails the signers. Turn off to send the signing links yourself.',
	},
	{
		displayName: 'Send in Order',
		name: 'sendInOrder',
		type: 'boolean',
		default: true,
		description:
			'Whether signers are asked one after the other, in the order listed, instead of all at once',
	},
	{
		displayName: 'Sender Email',
		name: 'senderEmail',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
		description: 'Reply-to address of the emails',
	},
	{
		displayName: 'Sender Name',
		name: 'senderName',
		type: 'string',
		default: '',
		description: 'Name the emails are sent on behalf of',
	},
];

const byName = (a: INodeProperties, b: INodeProperties) =>
	a.displayName.localeCompare(b.displayName);

const fileDocumentExtras: INodeProperties[] = [
	{ displayName: 'Description', name: 'description', type: 'string', default: '' },
	{
		displayName: 'Note',
		name: 'note',
		type: 'string',
		default: '',
		description: 'Message shown to signers',
	},
	{
		displayName: 'Prefill Fields (JSON)',
		name: 'prefillJson',
		type: 'json',
		default: '',
		description:
			'Fields filled in before sending, as a JSON array, for example [{"type":"textbox","page":1,"x":100,"y":30,"w":120,"h":20,"options":{"name":"amount","response":"1200"}}]',
	},
];

const fileDocumentOptions: INodeProperties[] = [...documentSettings(1), ...fileDocumentExtras].sort(
	byName,
);

const templateTitle: INodeProperties = {
	displayName: 'Title',
	name: 'title',
	type: 'string',
	default: '',
	description: 'Title of the new document; the template title by default',
};

const documentOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['document'] } },
	options: [
		{
			name: 'Create and Send',
			value: 'create',
			action: 'Create and send a document',
			description: 'Send a PDF for signature',
		},
		{
			name: 'Create Draft',
			value: 'createDraft',
			action: 'Create a draft document',
			description: 'Prepare a PDF and get a link to finish it in OpenSign',
		},
		{
			name: 'Create From Template',
			value: 'createFromTemplate',
			action: 'Create a document from a template',
			description: 'Send a template, with its fields already placed',
		},
		{ name: 'Delete', value: 'delete', action: 'Delete a document' },
		{
			name: 'Download',
			value: 'download',
			action: 'Download a document',
			description: 'Download the PDF or its completion certificate',
		},
		{
			name: 'Get',
			value: 'get',
			action: 'Get a document',
			description: 'Get a document with its status and audit trail',
		},
		{
			name: 'Get Many',
			value: 'getMany',
			action: 'Get many documents',
			description: 'List documents by status',
		},
		{
			name: 'Get Signing Links',
			value: 'getSigningLinks',
			action: 'Get signing links',
			description: 'Get the signing link of each signer',
		},
		{
			name: 'Resend Email',
			value: 'resendEmail',
			action: 'Resend the signature request email',
			description: 'Send the request again to one signer',
		},
		{
			name: 'Revoke',
			value: 'revoke',
			action: 'Revoke a document',
			description: 'Cancel a document that is out for signature',
		},
	],
	default: 'create',
};

const documentFields: INodeProperties[] = [
	idField(
		'document',
		['delete', 'download', 'get', 'getSigningLinks', 'resendEmail', 'revoke'],
		'documentId',
		'Document ID',
		'The objectId of the document',
	),
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show('document', ['create', 'createDraft']),
		hint: 'The name of the input binary field holding the PDF',
	},
	{
		displayName: 'Title',
		name: 'title',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show('document', ['create', 'createDraft']),
	},
	{
		displayName: 'Signers',
		name: 'signers',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Signer',
		required: true,
		default: {},
		displayOptions: show('document', ['create', 'createDraft']),
		options: [
			{
				displayName: 'Signer',
				name: 'signer',
				values: [
					{
						displayName: 'Fields (JSON)',
						name: 'widgetsJson',
						type: 'json',
						default: '',
						description:
							"All fields of this signer as a JSON array, copied from OpenSign's Debug UI, for example	[{'type':'signature','page':1,'x':244,'y':71,'w':150,'h':50},{'type':'date','page':1,'x':244,'y':130,'w':100,'h':20}	]. Replaces the signature box.",
					},
					{
						displayName: 'Role',
						name: 'role',
						type: 'string',
						default: '',
						placeholder: 'Client',
					},
					{
						displayName: 'Signature Height',
						name: 'signatureHeight',
						type: 'number',
						default: 50,
					},
					{
						displayName: 'Signature Page',
						name: 'signaturePage',
						type: 'number',
						default: 1,
						description: 'Page of the signature box. Ignored when Fields (JSON) is set.',
					},
					{
						displayName: 'Signature Width',
						name: 'signatureWidth',
						type: 'number',
						default: 150,
					},
					{
						displayName: 'Signature X',
						name: 'signatureX',
						type: 'number',
						default: 50,
						description:
							"Left edge of the signature box, in PDF points from the left. OpenSign's Debug UI shows the values.",
					},
					{
						displayName: 'Signature Y',
						name: 'signatureY',
						type: 'number',
						default: 50,
						description: 'Top edge of the signature box, in PDF points from the top',
					},
				],
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['create', 'createDraft']),
		options: fileDocumentOptions,
	},
	idField(
		'document',
		['createFromTemplate'],
		'templateId',
		'Template ID',
		'The objectId of the template',
	),
	{
		displayName: 'Signers',
		name: 'templateSigners',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Signer',
		required: true,
		default: {},
		displayOptions: show('document', ['createFromTemplate']),
		description: 'One per role of the template',
		options: [
			{
				displayName: 'Signer',
				name: 'signer',
				values: [
					{
						displayName: 'Role',
						name: 'role',
						type: 'string',
						default: '',
						description: 'Role name exactly as in the template',
					},
					...signerIdentity,
				],
			},
		],
	},
	{
		displayName: 'Prefill Fields',
		name: 'prefill',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('document', ['createFromTemplate']),
		description: 'Values for template fields, filled in before sending',
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{
						displayName: 'Field Name',
						name: 'name',
						type: 'string',
						default: '',
						description: 'Name of the field in the template',
					},
					{ displayName: 'Value', name: 'response', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Options',
		name: 'templateOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['createFromTemplate']),
		description: 'Leave an option out to keep the value of the template',
		options: [...documentSettings(0), templateTitle].sort(byName),
	},
	{
		displayName: 'Status',
		name: 'status',
		type: 'options',
		required: true,
		options: [
			{ name: 'Completed', value: 'completed' },
			{ name: 'Declined', value: 'declined' },
			{ name: 'Draft', value: 'draft' },
			{ name: 'Expired', value: 'expired' },
			{ name: 'In Progress', value: 'inprogress' },
		],
		default: 'inprogress',
		displayOptions: show('document', ['getMany']),
	},
	...returnAllAndLimit('document', 'getMany'),
	{
		displayName: 'File',
		name: 'downloadWhat',
		type: 'options',
		required: true,
		options: [
			{
				name: 'Document',
				value: 'file',
				description: 'The PDF, signed once the document is completed',
			},
			{
				name: 'Completion Certificate',
				value: 'certificate',
				description: 'Available once the document is completed',
			},
		],
		default: 'file',
		displayOptions: show('document', ['download']),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputBinaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show('document', ['download']),
		hint: 'The name of the output binary field to put the file in',
	},
	{
		displayName: 'Signer Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		required: true,
		default: '',
		displayOptions: show('document', ['resendEmail']),
		description: "Email of the signer to remind; must be one of the document's signers",
	},
	{
		displayName: 'Options',
		name: 'resendOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['resendEmail']),
		options: [
			{
				displayName: 'Email Body',
				name: 'emailBody',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
			},
			{ displayName: 'Email Subject', name: 'emailSubject', type: 'string', default: '' },
		],
	},
	{
		displayName: 'Options',
		name: 'revokeOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['revoke']),
		options: [
			{
				displayName: 'Reason',
				name: 'reason',
				type: 'string',
				default: '',
				description: 'Shown to the signers',
			},
		],
	},
];

const templateFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['template'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Get a template',
				description: 'Get a template with its roles and fields',
			},
			{ name: 'Get Many', value: 'getMany', action: 'Get many templates' },
		],
		default: 'getMany',
	},
	idField('template', ['get'], 'templateId', 'Template ID', 'The objectId of the template'),
	...returnAllAndLimit('template', 'getMany'),
];

const contactFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['contact'] } },
		options: [
			{ name: 'Create', value: 'create', action: 'Create a contact' },
			{ name: 'Delete', value: 'delete', action: 'Delete a contact' },
			{ name: 'Get', value: 'get', action: 'Get a contact' },
			{ name: 'Get Many', value: 'getMany', action: 'Get many contacts' },
		],
		default: 'create',
	},
	idField('contact', ['delete', 'get'], 'contactId', 'Contact ID', 'The objectId of the contact'),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show('contact', ['create']),
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		required: true,
		default: '',
		displayOptions: show('contact', ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'contactFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('contact', ['create']),
		options: [
			{ displayName: 'Company', name: 'company', type: 'string', default: '' },
			{ displayName: 'Job Title', name: 'jobTitle', type: 'string', default: '' },
			{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
		],
	},
	...returnAllAndLimit('contact', 'getMany'),
];

const accountFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Get the account',
				description: 'Get the account the token belongs to',
			},
			{
				name: 'Get Credits',
				value: 'getCredits',
				action: 'Get API credits',
				description: 'Get the API credits left',
			},
		],
		default: 'get',
	},
];

export const properties: INodeProperties[] = [
	resourceProperty,
	...accountFields,
	...contactFields,
	documentOperations,
	...documentFields,
	...templateFields,
];
