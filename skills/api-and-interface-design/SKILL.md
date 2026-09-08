---
name: api-and-interface-design
description: Guides stable API and interface design for APIs, module boundaries, and public contracts.
---

# API and Interface Design

Use this skill when designing or changing a public API, module boundary, component contract, schema that defines an API, or a frontend/backend interface.

## Core decisions

- Define the contract before implementation: inputs, outputs, errors, side effects, ordering, idempotency, pagination, and compatibility.
- Treat every observable behavior as a possible contract (Hyrum's Law); expose only intentional behavior and plan deprecation before removal.
- Prefer extending optional fields over changing or removing existing fields. Avoid making consumers choose between versions; extend rather than fork.
- Validate untrusted data at system boundaries, including third party responses and configuration. Internal code may rely on established type contracts.
- Use one predictable error strategy across the surface, with machine readable codes and human readable messages; never expose internal details.
- Keep names, identifiers, input/output types, and variant states explicit and consistent with the existing project.

For REST, GraphQL, TypeScript, pagination, errors, and compatibility examples, read [references/interface-patterns.md](references/interface-patterns.md) when the current task needs them.

## Workflow

1. Inspect existing consumers, current behavior, project conventions, and relevant ADRs.
2. Write the contract and compatibility impact before implementation.
3. Identify boundary validation, failure semantics, ownership, authorization, and migration/deprecation needs.
4. Define tests at the public seam and include representative success, failure, empty, and boundary cases.
5. Record only decisions with lasting tradeoffs; keep implementation detail out of the public contract.

## Verification

- Existing consumers remain compatible or have an explicit migration path.
- Error, null, ordering, pagination, and idempotency semantics are consistent.
- External input and third party responses are validated at the boundary.
- Contract tests cover the public interface without asserting implementation details.

For compatibility rationale and review details, read [contract-principles.md](references/contract-principles.md).
