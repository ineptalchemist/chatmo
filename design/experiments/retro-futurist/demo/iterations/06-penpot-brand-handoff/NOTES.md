# Interactive demo iteration 06 — Penpot brand handoff

- Rebuilds the top-bar wordmark from the checked-in Penpot-derived component contract: Space Mono 700 text plus the shared four-point sparkle path at 11px and 6px.
- Keeps the Penpot UI typography pairing: DM Mono 400/500 for interface copy, with 700 mapped to the self-hosted Medium face.
- Rebuilds the profile control as Penpot's 44px hit target around a 32px avatar, framed by 16px / 9px / 6px sparkles.
- Retints brand sparkles per palette: Pearl rose/iris/sage and Sunfade apricot-or-cherry/seafoam/cream. The wordmark itself tracks the palette ink rather than a fixed old color.
- Uses native inline SVG/HTML/CSS; no Penpot raster export is needed and no external assets are introduced.
- Preserves iteration 05 story art, the 350×549 card, rail shadow bleed, dock clearance, seven-story carousel, palette persistence and responsive behavior.

Implementation note: the Penpot MCP plugin bridge was not connected in this session, so the exact geometry was taken from the repository's Penpot-derived `SparkleGroup.astro`, `ProfileButton.astro`, `AppTopBar.astro` and typography token documentation rather than guessing or inventing new brand shapes.

Verification: reviewed all four palettes; Space Mono and DM Mono fonts load locally; wordmark sparkles measure 11px/6px, profile sparkles 16px/9px/6px, profile hit target 44px with a 32px avatar, mobile card remains 350×549, zero page overflow and zero vertical carousel jump, story 7 centers correctly, palette persistence works, no browser/page errors or remote assets, JS syntax and balanced CSS pass.
