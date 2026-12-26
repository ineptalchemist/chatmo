# Story scene preview fixtures

Dev fixture art only — never production story content. They live in
`fixtures/dev/story-scenes/` (not `public/`) so `astro build` never copies
them into `dist/client`; `src/pages/dev/story-scenes/[name].ts` serves only
these three names in development and everything under `/dev/*` answers 404 in
production through `src/middleware.ts`.

`dusk.png`, `sea.png` and `garden.png` are copied unmodified from the
`chatmo-design` repository's `design/assets/story-scenes/` directory
(306×480 Penpot exports with 26px corner radius). They were created as
original artwork in that repository's Penpot file with no external image
assets, and stand in for member photos only in the deterministic `/dev/stories`
preview.

The `/dev/stories` preview uses a fixed clock (`NOW = 2026-12-21T18:00:00Z`) and
a local cast — maya (dusk), theo (sea), ines (garden), jules (comments only)
and an optional own story. The `desktop-expanded` fixture carries the full
v1.8 desktop v2 alt-text description in place of maya's short rail caption
(same story record, preview-only text), and three comments (theo, ines, jules)
with relative timestamps. The desktop v2 expanded frame fills the 1000×640 card
with `dusk.png` cropped full-bleed (`object-fit: cover`), so no wide scene
asset is needed for the preview; both themes follow `prefers-color-scheme`.

Live story cards show member-uploaded images through the BFF blob route
(`/media/<repo>/<cid>`), never these files.
