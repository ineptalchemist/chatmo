# Retro-futurist HTML iterations

The live study is in the parent directory:

- `../index.html`
- `../styles.css`
- `../alternate-palette-draft.html`

Each numbered folder is an immutable repo checkpoint. Never overwrite a checkpoint; copy the live files into a new numbered folder before the next design pass, then update this file.

## 04 — paired palettes before alignment

`04-paired-palettes-before-alignment/`

Restored checkpoint representing the first four-state comparison before the optical-alignment pass:

- Palette A: Pearl-nebula dark/light
- Palette B: Sunfade dark/light
- Earlier ACTIVE NOW / circle-count treatment
- 32/34px dock pill and 26/28px story-card radii
- No component-aligned brand micro-line

This folder was reconstructed from the current session after the shared checkout advanced and removed the untracked experiment directory; it captures the specified state of that pass.

## 05 — optical alignment and status

`05-optical-alignment-and-status/`

- Shared 306px rail for brand, status, story, and indicator
- `unseen` / `7 stories` micro-row with a smaller dot
- `stories for your circle` under the wordmark
- Slightly rounder 28/30px story cards and 29px dock
- Stronger restrained carousel shadow
- Alternate Sunfade palette uses the same geometry

## 06 — carousel metadata row

`06-carousel-meta-row/`

- Moves `@maya.bsky.social` beneath the card in the shared 306px rail
- Adds `3 comments` on the opposite side of the same micro-row
- Lowers the card by four pixels and the internal author plate by four pixels
- Keeps status/header alignment unchanged
- Applies the same treatment to Palette B dark/light

## 07 — card scale and rail insets

`07-card-scale-rail-insets/`

Geometry-only refinement with palette unchanged:

- Card rail expands from 306px to 314px in the 390px study (`84px` total inset → `76px`).
- Cards become slightly less round: 27px dark / 28px light.
- Brand, status, metadata and indicator rails move inward by 4px to match the larger card.
- The center stack moves down 4px as a group; the card keeps its normal 18px local gap.
- The internal author plate lowers by 4px.
- Dock moves up 4px via a 22px bottom margin.
- The same measurements are applied to Sunfade dark/light.

## 08 — Sunfade card ratio

`08-sunfade-card-ratio/`

Carries the independently authored Sunfade study's satisfying near-full-width card ratio into the complete four-state comparison:

- Card returns to 350px in the 390px shell (`20px` side insets).
- Brand/status, handle/comment row and progress indicator align to the same 20px rail.
- The new micro-copy and metadata rows remain in place.
- Card radius remains 27/28px, dock remains 29px with 22px bottom clearance, and internal author text stays 10px from the card edge.
- Palette colors and component-local grain are unchanged.

## Next checkpoint

Before changing the live study again, create `09-<review-objective>/` from the live files and record what changed here.
