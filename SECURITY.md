# Security Policy

## Reporting a vulnerability

Use GitHub's private vulnerability reporting on this repository
(Security tab -> "Report a vulnerability"). Do not open a public issue for a
security problem.

Include what you did, what happened, and what you expected; the version (a
commit hash is fine); and anything that reproduces it.

We aim to acknowledge a report within a few days and to keep you updated until
it is resolved. Please give us a chance to fix it before disclosing publicly.

## Scope

Yapchat is a member-only web app on atproto spaces. Worth attention here:

- anything that leaks a member's OAuth session, a delegation token, a space
  credential, or the client keyset to the browser or another member;
- anything that lets a non-member read or write a space's data;
- injection in records rendered by the app, or in the OAuth flow.

## Known limitations

Spaces provide access control, not confidentiality: the space host and each
member's PDS can read the data, and nothing is end-to-end encrypted. See
`docs/concepts.md`.
