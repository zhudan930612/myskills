---
name: code-simplification
description: Simplifies code for clarity without changing behavior, when working code is harder to read, maintain, or extend.
---

# Code Simplification

Use after behavior is understood and preferably tested, during review, or when nesting, naming, duplication, and unnecessary abstraction materially slow comprehension. Do not simplify clean code, unknown code, performance critical code without evidence, or throwaway code.

## Invariants

Preserve outputs, errors, side effects, ordering, edge cases, performance requirements, and project conventions. Read the applicable rules, neighboring code, callers, tests, and git history before touching a fence. If behavior is uncertain, investigate first.

Prefer clear names, guard clauses, focused functions, explicit mappings, and removal of confirmed dead code. Do not optimize for line count, inline away useful concepts, combine unrelated responsibilities, or remove error handling and testability abstractions without evidence.

## Process

1. Understand responsibility, callers, collaborators, edge cases, tests, and historical constraints.
2. Identify a small, logically coherent simplification within the requested scope.
3. Apply it and run tests affected by that batch. If behavior changes or tests fail, revert or reconsider.
4. After the pass, run the project's required test, lint, formatter, and build gates that actually exist.
5. Review the diff for behavior preservation, project consistency, dead code, and unrelated churn.

Keep refactoring separate from feature or bug-fix behavior changes. Split commits only at independent logical boundaries; one atomic change may be one commit.

For language-specific examples, read [references/language-examples.md](references/language-examples.md) only when the current language requires them.

## Red flags

- Tests need modification merely to accept the simplification.
- The result is longer or harder to follow.
- Names are changed to personal preference rather than project convention.
- Unrelated files or large areas are refactored without scope.
- Error handling, performance characteristics, or public behavior are weakened.

## Verification

- [ ] Affected tests pass without weakening assertions.
- [ ] Existing required lint, formatter, and build checks pass.
- [ ] The diff is focused and reviewable.
- [ ] No error handling or public behavior was removed.
- [ ] The result is easier to understand for a teammate.

For behavioral invariants, refactoring techniques, and detailed review, read [refactoring-process.md](references/refactoring-process.md).
