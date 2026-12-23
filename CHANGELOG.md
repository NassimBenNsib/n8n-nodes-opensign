# Changelog

## 0.1.0

- OpenSign API credential: live, sandbox or self-hosted, API token, optional webhook security key, with a connection test.
- OpenSign node: Document → Create and Send (PDF from a binary field, signature box or fields JSON per signer), Create From Template (roles and prefilled fields), Create Draft, Get, Get Many by status, Get Signing Links, Download (PDF or certificate), Resend Email, Revoke and Delete; Template → Get and Get Many; Contact → Create, Get, Get Many and Delete; Account → Get and Get Credits.
- OpenSign Trigger: registers its own webhook without replacing another app's (unless asked), checks a URL token and, with a security key, the `x-webhook-signature` header, and can add the full document.
