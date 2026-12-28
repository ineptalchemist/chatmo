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
- Card, shell, dock and control shadows are palette-tinted rather than neutral black. The rail reserves internal bleed above and below each card, so the story shadow is not clipped at the lower edge while surrounding spacing stays fixed.
- Every story scene includes a restrained star field and celestial depth treatment so the full rail reads as an intergalactic world, even when the subject remains everyday/earthly.
- Card 4's blue-hour roof is set beneath layered orbital haze, a distant moon, comet light, a dimensional ringed planet and low atmospheric mist.
- Card 7's market garden keeps the canopy and vase but shifts to a cosmic setting with aurora ribbons, a ringed moon, luminous petals and translucent botanical light.

All fonts load from `public/fonts/`. Story, chip, pill, and dock grain is component-local; there is no full-phone grain overlay.
