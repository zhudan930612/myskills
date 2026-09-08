---
name: security-and-hardening
description: Hardens features that handle untrusted input, authentication, sensitive data, sessions, or external integrations.
---

# Security and Hardening

Use this skill when handling user input, authentication or authorization, sensitive data, file uploads, webhooks, payments, LLM output, or third party services.

## Threat model first

Map every trust boundary (HTTP, forms, uploads, webhooks, queues, third party responses, and LLM output), name the assets, and consider spoofing, tampering, repudiation, information disclosure, denial of service, and privilege escalation. Write abuse cases beside use cases and turn them into tests.

## Non-negotiable boundaries

- Validate external input at the system boundary and validate third party response shape and content before use.
- Parameterize database queries and encode output; never use user data in unsafe HTML, SQL, shell, or template evaluation.
- Use HTTPS, secure security headers, and secure session cookies; hash passwords with an approved password hash.
- Keep secrets out of source control and sensitive values out of logs and user-facing errors.
- Enforce authorization and least privilege server-side, including object ownership and tool arguments.
- Apply input size limits, timeouts, rate limits, and safe retry behavior appropriate to the threat model.
- Run the detected package manager's native audit against the committed lockfile before release.

## Approval boundaries

Ask before adding or changing authentication flows, storing new sensitive data, adding external integrations, changing CORS, adding uploads, modifying throttling, or granting elevated roles. Destructive or irreversible tool actions require confirmation; validate every tool argument.

For focused OWASP patterns, SSRF, session, headers, dependency audit, and LLM examples, read [references/security-patterns.md](references/security-patterns.md) as needed.

## Verification

- Abuse cases cover each trust boundary and sensitive asset.
- Tests exercise authorization failures, malformed input, data leakage, retries/timeouts, and relevant resource limits.
- No secrets or sensitive logs are present; headers, cookie flags, and dependency audit are verified in the actual project.

For a threat model and security review, read [threat-model-and-review.md](references/threat-model-and-review.md). For dependency auditing, secrets, or AI features, read [dependencies-secrets-and-ai.md](references/dependencies-secrets-and-ai.md).
