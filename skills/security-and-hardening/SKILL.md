---
name: security-and-hardening
description: "进行安全审查、修复安全缺陷或加固明确的信任边界时使用。"
---

# Security and Hardening

Use for a requested security review, a concrete security defect, or a trust-boundary change that needs hardening.

## Threat model first

Identify the assets and trust boundaries affected by the task. Use relevant abuse cases to guide changes and verification; expand the threat model only when the scope warrants it.

## Non-negotiable boundaries

- Validate external input at the system boundary and validate third party response shape and content before use.
- Parameterize database queries and encode output; never use user data in unsafe HTML, SQL, shell, or template evaluation.
- Use HTTPS, secure security headers, and secure session cookies; hash passwords with an approved password hash.
- Keep secrets out of source control and sensitive values out of logs and user-facing errors.
- Enforce authorization and least privilege server-side, including object ownership and tool arguments.
- Apply input size limits, timeouts, rate limits, and safe retry behavior appropriate to the threat model.
- Run the detected package manager's native audit against the committed lockfile before release.

## Approval boundaries

Proceed within the authorized change. Ask only when a consequential permission, data-use, or external-action decision remains unspecified; do not request approval again for an already authorized implementation.

For focused OWASP patterns, SSRF, session, headers, dependency audit, and LLM examples, read [references/security-patterns.md](references/security-patterns.md) as needed.

## Verification

- Abuse cases cover each trust boundary and sensitive asset.
- Tests exercise authorization failures, malformed input, data leakage, retries/timeouts, and relevant resource limits.
- No secrets or sensitive logs are present; headers, cookie flags, and dependency audit are verified in the actual project.

For a threat model and security review, read [threat-model-and-review.md](references/threat-model-and-review.md). For dependency auditing, secrets, or AI features, read [dependencies-secrets-and-ai.md](references/dependencies-secrets-and-ai.md).
