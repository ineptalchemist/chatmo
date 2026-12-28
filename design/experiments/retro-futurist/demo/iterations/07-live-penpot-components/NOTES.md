# Interactive demo iteration 07 — live Penpot component handoff

- Corrects iteration 06 by sourcing the mark geometry from the live Penpot file's `01 Components` page rather than from the older checked-in Astro implementation.
- `WordmarkVariants / Mobile` (shape `b97be7c9-6f64-8036-8009-28e56a345023`) exports as Space Mono 20px / 700, -0.2px tracking, zero flex gap and a 19×20 SVG group containing three paths:
  - 11×11 at (0,1)
  - 6×6 at (13,5)
  - 6×6 at (8,12)
- `ProfileButton` (shape `b97be7c9-6f64-8036-8009-28e56a009b4f`) exports as a 44×44 hit box, 32px avatar at (6,6), 1px border, DM Mono 13px / 500 initial and three sparkle paths:
  - 16×16 at (0,4)
  - 9×9 at (30,8)
  - 7×7 at (27,32)
- The exact Penpot SVG path data is in `index.html` and is retinted with three palette-owned brand variables across all four modes. The old fixed rose/iris/gold-only set is not hard-coded into the markup.
- The Penpot profile's solid avatar fill and no-shadow contract replace the interim ring/grain/drop-shadow treatment. The self-hosted files remain Space Mono and DM Mono; no Penpot/CDN font URLs are used at runtime.
- All prior story 4/7 art, 350×549 card ratio, rail shadow bleed, dock clearance, palette persistence and carousel behavior remain intact.

Verification: inspected/exported live Penpot `01 Components`, reviewed all four palettes in Chromium, browser-measured path boxes and wrapper/avatar geometry exactly match the component values above, Space Mono/DM Mono load locally, 390px card remains 350×549, zero page overflow and zero vertical carousel movement, story 4/7 center correctly, palette persists, no browser/page errors or remote requests, JS syntax and CSS braces pass.
