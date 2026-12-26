# Security

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Report them privately on GitHub: open the **Security** tab of this repository and click **"Report a vulnerability"**. Only the maintainer can see the report.

Helpful details:

- what an attacker could do
- steps to reproduce it, if possible with a small example page
- your version of GEO-Check and Chrome

Please never include real API keys or other people's data.

This is a small open source project without a security team. Reports are taken seriously, but there is no guaranteed response time.

## Supported versions

Only the latest version receives security fixes.

## Good to know for users

- GEO-Check does not store API keys permanently. They only stay in memory until you close Chrome or reload the extension.
- The AI section check sends the text of the current page to the provider you chose, but only when you click "Check sections". Do not use it on pages with confidential content unless you trust that provider with it.
- If you think a key has been exposed, delete it at your provider right away and create a new one.
