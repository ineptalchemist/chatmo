# Chatmo interactive palette demo

Standalone visual demo: one app instance, seven inline intergalactic story scenes, and four matched palette modes. It does not use production routes, data, a framework, CDN assets, or network requests.

## Run

From the repository root, serve the project with a static file server and open:

`http://localhost:PORT/design/experiments/retro-futurist/demo/`

## Controls

- Select Pearl-nebula dark/light or Sunfade dark/light from the palette controls. The selection persists locally when `localStorage` is available.
- Swipe horizontally or use the previous/next buttons.
- Focus the story rail and use `ArrowLeft` / `ArrowRight`.
- Select any indicator dot to center that story.
- The story card preserves the approved 350px / 549px visual relationship at a 390px shell and scales down to the available width on smaller screens.
- Palette state persists locally; programmatic carousel navigation does not move the page vertically or reset the palette.
- The page, shell, scene glows, chip and centre-action gradient switch together by palette instead of leaving Pearl/Sunfade ambient colour mixed together.
- Pearl uses a two-stop rose → iris button gradient; Sunfade uses a two-stop apricot → cherry gradient.
- The wordmark follows the Penpot handoff: self-hosted Space Mono 700 text with the 11px/6px two-sparkle group; UI copy uses the Penpot DM Mono 400/500 stack (700 maps to Medium).
- The profile control follows the Penpot 44px hit target around a 32px avatar, with 16px/9px/6px sparkles. Wordmark/profile sparkle colors are owned by each of the four palette modes rather than fixed to the old rose/iris/gold-only set.
- Card, shell, dock and control shadows are palette-tinted rather than neutral black. The rail reserves internal bleed above and below each card, so the story shadow is not clipped at the lower edge while surrounding spacing stays fixed.
- Every story scene includes a restrained star field and celestial depth treatment so the full rail reads as an intergalactic world, even when the subject remains everyday/earthly.
- Card 4 is now an original twin-moon tide scene: a calm alien sea, moon reflections, atmospheric horizon and a small orbital craft. No building/house motif remains.
- Card 7 is now an original deep-space rift scene: a luminous gate, crossing orbital arcs, drifting shards, a tiny transit craft and nebula haze. No flowers or botanical forms remain.

All fonts load from `public/fonts/`. Story, chip, pill, and dock grain is component-local; there is no full-phone grain overlay.
