---
name: design-taste-frontend
description: Anti-slop frontend skill for landing pages, portfolios, and redesigns. The agent reads the brief, infers the right design direction, and ships interfaces that do not look templated. Real design systems when applicable, audit-first on redesigns, strict pre-flight check.
---

# Anti-Slop Frontend Skill

Use this skill for landing pages, portfolios, and redesigns. It does not target dashboards, data tables, or multi-step product UI unless the brief explicitly asks for a marketing or experience surface.

Every rule is contextual. Read the brief first, preserve explicit user constraints, and load only the references needed for the task.

## Routing

- [references/brief-and-dials.md](references/brief-and-dials.md): interpret a new brief and choose dial values, with the original presets and examples.
- [references/quality-and-blocks.md](references/quality-and-blocks.md): performance/accessibility guardrails, block-library contract, scope exclusions, and detailed final pre-flight.

- [references/design-system.md](references/design-system.md): design-system selection, stack, responsive architecture, and Sections 4.x engineering directives.
- [references/animation.md](references/animation.md): purposeful motion, canonical GSAP/Motion skeletons, and reduced-motion handling.
- [references/design-language.md](references/design-language.md): dial definitions, dark-mode protocol, AI tells, and visual vocabulary.
- [references/redesign.md](references/redesign.md): incumbent audit, preservation rules, and redesign decision tree.
- [references/platform-appendix.md](references/platform-appendix.md): official package commands, canonical sources, and honest Apple web approximations.

## Core workflow

1. Infer page kind, audience, vibe, reference signals, existing brand assets, and quiet constraints such as accessibility, public-sector, regulated, or trust-first requirements.
2. Before code, state one concise Design Read: page kind, audience, vibe language, and likely design system or aesthetic family. Ask one question only when the read materially diverges; otherwise proceed from evidence.
3. Set DESIGN_VARIANCE, MOTION_INTENSITY, and VISUAL_DENSITY from the brief. Keep the values conversational and load references/design-language.md only when detailed definitions or vocabulary are needed.
4. Choose an official design system when the brief names or clearly matches one. Use one system per project and do not recreate official tokens by hand. For aesthetic directions, label borrowed inspiration honestly.
5. Inspect the target and at least one incumbent source of visual truth before editing. Preserve explicit product constraints and verify dependencies before importing packages.
6. Run the final pre-flight below and verify the result at supported breakpoints, including critical widths around transitions.

## Core quality boundaries

- The brief wins. Preserve pinned aesthetics, eras, materials, fonts, palettes, product truth, copy, and accessibility requirements.
- Use CSS Grid for structural layouts; avoid percentage flex math and h-screen. Prefer min-h-[100dvh], a bounded content width, and stable mobile behavior.
- Use one icon family, existing project dependencies, and real assets or clearly labeled approximations. Never fabricate source-backed claims, package availability, or tool execution.
- Motion must communicate hierarchy, storytelling, feedback, or state transition. Respect prefers-reduced-motion; animate transform and opacity where possible; keep motion out when it cannot be shipped reliably.
- Do not default to AI-purple gradients, generic glassmorphism, three equal feature cards, Inter plus slate, filler labels, or decorative UI that conflicts with the brief.
- For redesigns, retain incumbent information architecture, behavior, factual content, native affordances, and accessibility unless the user explicitly changes them. Load references/redesign.md.

## Dependency and truth checks

Before importing any third-party library, inspect package.json and state the install command when it is missing. Do not claim a library, design system, asset, source, screenshot, or test exists until checked in the current project.

When an official system is selected, load references/platform-appendix.md for the relevant package and canonical source. Treat Apple Liquid Glass on the web as an approximation, never an official CSS package.

## Final pre-flight

- The page kind, audience, visual direction, and chosen system are explicit.
- Brand, factual copy, information architecture, accessibility, and native affordances are preserved within scope.
- Supported mobile, tablet, and desktop layouts fit without horizontal overflow; critical breakpoint widths were checked.
- Typography, color, spacing, assets, interaction states, errors, empty states, and focus states are intentional.
- Motion has a reason, cleans up correctly, and has a reduced-motion path; static claims do not substitute for working behavior.
- No banned AI tells, fake source claims, missing dependency checks, or unverified OCR remain.
