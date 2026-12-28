# Interactive demo iteration 01 — card ratio + interaction review

Source: reviewer-informed first standalone demo checkpoint.

- One 390×844 app shell with 7 inline stories.
- Four CSS-variable palettes: Pearl-nebula dark/light and Sunfade dark/light.
- Story card matches the Sunfade comparison ratio: 350px at 390px; `306 / 480` aspect ratio; 20px edge rail.
- Horizontal scroll-snap carousel with real centered stories, prev/next, clickable dots, keyboard arrows and touch swipe.
- Programmatic navigation uses `rail.scrollTo`, not `scrollIntoView`, so it cannot vertically move the page; scroll sync is paused while a programmatic smooth scroll settles.
- Indicator hit targets are 24px with the 7px/22px visuals drawn in `::after`.
- Touch action supports both pan-x and pan-y.
- Narrow-layout breakpoint moved to 840px to avoid 801–806px grid overflow.
- Only the story-position region is a live carousel announcement; palette selection remains independently announced.
- Brand/status/meta text is slightly larger and the dot/indicator hierarchy is preserved.
- Palette-specific ambient shell tints are tokens, so Sunfade does not inherit Pearl background haze.

Verification: JS syntax passed; exactly 4 palette buttons / 7 stories / 7 indicators; no remote source/href; balanced braces; all local font files exist.
