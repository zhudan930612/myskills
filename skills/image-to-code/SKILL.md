---
name: image-to-code
description: Translate a chosen or necessary visual website direction into faithful, premium frontend code through analyzable section references and disciplined extraction.
---

# Image to code

Use for visually important web design and implementation work. The goal is a readable, art-directed reference translated faithfully into frontend, with generous spacing, clear hierarchy, strong imagery, and no nested-box or card spam.

## Trigger boundary

Use image generation first when the user explicitly chooses “先出图再实现”, asks for a new visual direction, or the task genuinely needs a new reference to resolve an underdefined visual brief. When the user supplies a visual reference, analyze that reference directly. For a local style fix or an already-defined implementation, inspect and edit the existing UI without generating a new image.

## Core workflow

1. Infer the site type, conversion goal, and section count (landing page defaults to 6; full website to 8 when unclear).
2. If generation is in scope, plan one large horizontal image per section and announce the count; generate extra standalone detail images only when text, controls, spacing, or a complex section is unclear. Never crop a larger board to create a section reference.
3. Analyze every image as a specification before coding: readable copy, type scale, wrapping, alignment, spacing, gutters, cards, buttons, colors, image treatment, grid, density, and unresolved details.
4. Implement the same section order, text/image balance, typography mood, spacing rhythm, palette, and component logic. Invent only details the reference leaves ambiguous.
5. Verify first-view clarity, responsive stacking, fixed media frames, and visual fidelity; verify primary image count when generation is in scope.

## Hard constraints

- Keep the hero clean, spacious, readable on a small laptop, and conversion-aware; avoid reflexive left-text/right-image composition.
- For a multi-section generated set, use one horizontal image per section; section count must equal primary image count. Keep all images in one brand world with consistent palette, type, CTA family, radius, image grade, and tone.
- Prefer real image-led structure where appropriate, including at least two meaningful image moments for multi-section sites; use stable aspect-ratio media frames.
- Avoid generic gradients, floating blobs, cloned sections, fake KPI rows, tiny pills, unreadable labels, marquee noise, and cards inside cards inside cards.

## Read references only when relevant

- [workflow-and-trigger.md](references/workflow-and-trigger.md): decide whether generation is warranted and follow the section-first workflow.
- [extraction-and-fidelity.md](references/extraction-and-fidelity.md): extract text, typography, spacing, controls, color, and missing detail from references.
- [art-direction.md](references/art-direction.md): choose composition, background, image, responsive, and rhythm rules for a new direction.
- [quality-and-output.md](references/quality-and-output.md): apply anti-slop, typography, rhythm, density, packs, consistency, clarity, response, and examples.

## Response

When generating, state “Generating N horizontal images, one per section”, label each `Section X of N: <name>`, complete the full set, then implement or hand off only after analysis. When no generation is in scope, skip that announcement and proceed from the supplied or existing reference.
