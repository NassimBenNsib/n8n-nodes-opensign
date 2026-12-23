# n8n-nodes-opensign

![n8n-nodes-opensign: OpenSign e-signatures in your n8n workflows](https://raw.githubusercontent.com/NassimBenNsib/n8n-nodes-opensign/main/assets/banner.png)

> **Unofficial: not affiliated with, endorsed by, or supported by OpenSign Labs.**
> The OpenSign name and logo belong to their owner and are used here only to identify the service this node connects to.

An [n8n](https://n8n.io) community node for [OpenSign](https://www.opensignlabs.com), the open-source e-signature platform. Send PDFs and templates for signature, follow, remind, revoke and download documents, manage contacts, and start workflows when a document is viewed, signed, completed or declined.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Limitations](#limitations)
- [Development](#development)

## Installation

Requires **n8n 1.85 or newer** with community nodes enabled.

In n8n, go to **Settings → Community Nodes → Install** and enter `n8n-nodes-opensign`.
See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

1. In OpenSign, open **Settings → API Token** and generate a token.
2. In n8n, create an **OpenSign API** credential, pick the **Environment** and paste the token.

| Environment | API address | Token |
|---|---|---|
| Live | `https://app.opensignlabs.com/api/v1.1` | **Generate Live API Token** (needs a paid Professional or Teams plan) |
| Sandbox | `https://sandbox.opensignlabs.com/api/v1.1` | **Sandbox API Token**, on every plan, including free. Use it to try the node. |
| Self-Hosted | your own, for example `https://sign.example.com/api/v1.1` | The API needs a paid self-hosted plan |

Live and sandbox are separate: a live token does not work in the sandbox, and templates, contacts and webhooks of one are not in the other.

The connection test reads your account. OpenSign answers a wrong token with *Invalid API token!* (HTTP 405), and the node then reminds you to check the environment.

**Webhook Security Key** is optional and only used by the trigger; see [Trigger](#trigger).

## Operations

Errors show OpenSign's own message, for example *"OpenSign: Document not found!"*. Input is checked before OpenSign is called, so a typo fails fast with a message naming the signer and field. With **Continue On Fail**, the item gets `error` instead.

Sending documents uses OpenSign API credits.

### Document → Create and Send

Sends a PDF for signature and returns its `objectId` and `signurl` (each signer's signing link).

- **Input Binary Field:** the field holding the PDF, for example from **Read/Write Files from Disk** or **HTTP Request**. The sandbox accepts files up to about 5 MB.
- **Title.**
- **Signers:** name and email, with optional phone, company, job title and role. Each signer gets a signature box: set its **page**, **X** and **Y** (top-left corner, in PDF points) and **width** and **height**. For several fields per signer (initials, date, text, checkbox, …) paste them as **Fields (JSON)** instead. OpenSign's [Debug UI](https://app.opensignlabs.com/debugpdf) lets you place fields on your PDF and copy that JSON.
- **Options:** note, description, days to complete, email subject and body (with OpenSign variables like `{{receiver_name}}` and `{{signing_url}}`), **Send Email** (turn off to send the signing links yourself), send in order, OTP, guided tour, redirect URL, sender name and email, allow modifications, automatic reminders, merged certificate, notify on signatures, BCC, folder, pen colors and **Prefill Fields (JSON)**.

### Document → Create From Template

Sends one of your OpenSign templates, with its fields already placed. This is the easiest way to send the same document again and again.

- **Template ID** (from **Template → Get Many**).
- **Signers:** one per role of the template, with the **role name exactly as in the template**.
- **Prefill Fields:** values for template fields by field name. For a checkbox, give the choices as a JSON array, like `["red","blue"]`.
- **Options:** the same as above, plus a new title. An option you leave out keeps the template's value.

### Document → Create Draft

Like Create and Send, but the document stays a draft. Returns `document_id` and a `url` to review and send it in OpenSign.

### Document → Get / Get Many / Get Signing Links

**Get** returns a document with its `status`, signers, `file` (the PDF, signed once completed), `certificate` and `audit_trail` (when each signer viewed and signed). **Get Many** lists documents of one status: draft, in progress, completed, expired or declined. **Get Signing Links** returns each signer's link.

### Document → Download

Downloads the document's PDF (signed once it is completed) or its completion certificate into a binary field, named after the document title. The certificate exists once everyone has signed.

### Document → Resend Email / Revoke / Delete

**Resend Email** sends the signature request again to one signer, optionally with your own subject and body. **Revoke** cancels a document that is out for signature, with an optional reason. **Delete** removes it.

### Template → Get / Get Many

Templates with their roles and fields. Use the role names in **Create From Template**.

### Contact → Create / Get / Get Many / Delete

Your OpenSign contacts. OpenSign refuses to create a contact whose email already exists.

### Account → Get / Get Credits

The account the token belongs to, and the API credits left.

## Trigger

**OpenSign Trigger** starts a workflow when a document is created, viewed, signed (by one signer), completed (by everyone), declined or revoked. OpenSign's docs don't confirm the event name for a revoke; it may arrive as **Document Declined**, so select both if you need revokes.

1. Add an **OpenSign Trigger** node with your OpenSign credential and pick the events.
2. Activate the workflow.

The trigger registers its webhook with OpenSign when the workflow is activated, and removes it when the workflow is deactivated.

**OpenSign has one webhook per account** (and one for the sandbox). So that the trigger never cuts off another app that uses it:

- If the account's webhook is free, or already points at this trigger, the trigger takes it.
- If it points somewhere else, activation fails and says where, without changing anything. Turn on **Options → Replace Existing Webhook** to take it over anyway; the other address then stops receiving OpenSign events.
- Listening for a test event takes the same slot, so it is refused while the workflow is active, even with **Replace Existing Webhook** on. Deactivate the workflow first, or test with the sandbox.
- On deactivation, the trigger removes the webhook only if it points at this trigger.
- Live webhooks need a paid OpenSign plan; sandbox webhooks work on every plan.

**Security.** The trigger adds a random token to the URL it registers, and refuses (401) any call without it. For more, also check signatures:

1. Activate the workflow, so the webhook exists in OpenSign.
2. In OpenSign, open **Settings → Webhook**, click **Enable Authentication**, then **Generate**, and save.
3. Paste the key into the credential's **Webhook Security Key**.

The trigger then also checks the `x-webhook-signature` header (HMAC-SHA256) of every call. A refused call is logged in n8n, saying whether the header was missing or did not match. OpenSign's docs don't say whether the key survives when the trigger re-registers the webhook, so if calls are refused after you deactivate and reactivate, check the key in OpenSign again.

The workflow gets OpenSign's payload: `event`, `objectId` (the document ID), `name`, `file`, `signers`, and per event fields such as `signer` and `signedAt`, `viewedBy`, `declinedBy` and `declinedReason`, or `certificate` and `completedAt`. Turn on **Include Document Details** to also get the full document (`document`). If that lookup fails, the workflow still runs, with `document: null` and `document_error`.

| Situation | Response to OpenSign | Workflow |
|---|---|---|
| Right token (and signature, with a security key), selected event | 200 | Runs |
| Event not selected or no event in the body | 200 | Does not run |
| Missing or wrong token or signature | 401 | Does not run |

## Limitations

- Supported: documents (send, from template, draft, get, list, links, download, resend, revoke, delete), templates (get, list), contacts (create, get, list, delete), account and credits, and the webhook trigger.
- Not supported yet: self sign, editing documents and templates, creating templates, public templates, folders, updating contacts, signer IPs and form data.
- Built from OpenSign's API reference and tested with unit tests; not yet tested against the live OpenSign API with a real token.

## Development

```bash
npm install
npm run dev     # starts n8n locally with this node loaded
npm test        # unit tests
npm run lint    # n8n community-node rules (strict)
npm run build
```

Releases are published from GitHub Actions with npm provenance (`.github/workflows/publish.yml`), as n8n requires for community nodes. One-time setup: add an npm Trusted Publisher for this repository, or an `NPM_TOKEN` secret. Then run `npm run release`.

## License

[MIT](LICENSE.md)
