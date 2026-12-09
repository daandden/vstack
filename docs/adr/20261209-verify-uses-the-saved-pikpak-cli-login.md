# Verify uses the saved PikPak CLI login

On 2026-12-09, the user chose to have Verify use their own saved PikPak CLI login. The separate launcher token returned HTTP 401. This amends the Verify consequence in [ADR 20261130-open-pencil-uploads-the-approved-design-without-a-separate-question](20261130-open-pencil-uploads-the-approved-design-without-a-separate-question.md).

## Consequences

- Verify's writable and download-only commands depend on the user's saved login. The official CLI refreshes that login in place when needed. The launcher checks file metadata without reading the login files.
- The CLI still runs in separate, run-owned homes. The failing-login case uses a separate empty home and an invalid token. It never touches the saved login.
