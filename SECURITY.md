# Security policy

## Supported versions

Security fixes are made for the latest snapshot on `main` and for the hosted instance at <https://openpairing.org>. Older snapshots are not maintained.

## Reporting a vulnerability

Please do not open a public issue or pull request for a vulnerability. Report it privately in one of these ways:

- on GitHub: **Security → Advisories → Report a vulnerability** in this repository
- by email: <mail@openpairing.org>

Please include:

- what the problem is and what an attacker could do with it
- the steps to reproduce it, or a proof of concept
- the affected version or commit, and whether it is the hosted instance, a self-hosted one or the offline edition
- the role of the account used, if any
- whether and how you would like to be credited

Do not include personal data of real players or users.

## What to expect

OpenPairing is a volunteer project. We aim to acknowledge a report within about a week and will keep you informed about the assessment and the fix. Please give us reasonable time to publish a fix before you disclose the details.

## Testing

Test against your own installation; the [README](README.md#development-set-up) describes how to set one up. Do not run tests against openpairing.org that could affect other users' data or the availability of the service, such as automated scans, load tests, or access to or changes of data that is not yours. If you come across other people's data by accident, stop and report it.

Vulnerabilities in third-party dependencies are best reported to their maintainers. Do tell us if OpenPairing is affected through the way it uses them.
