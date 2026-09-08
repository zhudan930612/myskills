---
name: imagegen-frontend-web
description: Generate premium, conversion-aware website design references with exactly one separate horizontal image for every section and a consistent visual system.
---

# Web image direction

Use for landing pages, marketing sites, product pages, portfolios, and frontend design references. The output is a set of standalone, readable horizontal section images that a developer can implement.

## Hard output rule

Generate exactly one separate horizontal image per section. Landing page without a count defaults to 6 sections; full website defaults to 8. Four sections means four images; twelve means twelve. Never collapse multiple sections into one tall board or return fewer images. Label every image `Section X of N: <name>` and finish the set.

## Core direction

- Choose one visual world: palette, typography, CTA family, radius, image grade, material, and tone. Vary composition, density, section size, and background mode within that world.
- Choose a hero scale decisively (giant statement, mid editorial, or mini minimalist). The hero must be clean, spacious, readable, conversion-aware, and visible on a small laptop. Consider centered-over-image, image-as-canvas, bottom corners, off-grid, or stacked composition before left-text/right-image.
- Every section has a job: hook, proof, education, use case, conversion, or closure. Maintain a clear hook → proof → action path and one unmistakable primary CTA per major tier.
- Use image-led structure when the brief allows it, including full-bleed or graded imagery, while preserving text contrast. Include varied image crops in multi-section work and fixed, implementation-friendly media frames.
- Avoid generic SaaS cards, purple-blue AI gradients, floating blobs, tiny fake labels, unreadable logo strips, pointless KPIs, cloned splits, and dense walls of content.

## Read references only when relevant

- [direction-and-hero.md](references/direction-and-hero.md): map the brief to theme, background, typography, hero, composition, and CTA decisions.
- [section-system.md](references/section-system.md): enforce one-image-per-section, continuity, rhythm, imagery, spacing, color, and anti-slop rules.
- [output-and-packs.md](references/output-and-packs.md): choose signature components and 4/8/12-section page packs, then apply response and quality checks.

## Response behavior

State the section count before generation, generate every section sequentially when needed, and do not stop early or summarize in place of the images. For minimalist briefs, honor restraint and suspend the usual full-bleed preference; for atmospheric briefs, use confident graded backgrounds.
