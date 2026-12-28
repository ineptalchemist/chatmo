# Chatmo art-direction experiments — paired palettes

**Status:** active HTML-only exploration; not a production token or component contract.

## Written direction

Chatmo should feel like a **social instrument from a future that never happened**: pearl-nebula colour, fine film grain, soft chromatic bloom and restrained nostalgic detail, grounded by modern readability, hierarchy and touch targets. The current goal is less “galaxy wallpaper” and more “a familiar friends app containing luminous, grainy little worlds.”

## Active comparison

Open `index.html` for four states:

1. Palette A / dark — Signal Garden / Pearl-nebula
2. Palette A / light — Pearl Prism / creamier pearl
3. Palette B / dark — Sunfade
4. Palette B / light — Sunfade

Palette B lives in `alternate-palette-draft.html` and is embedded into the comparison with its own isolated styles. It was independently explored using midnight umber, oxidized teal, seafoam, apricot, cherry and cream.

## Current geometry and hierarchy

- The brand block, status row, story card and indicator use the same 350px rail in the 390px study (20px side insets), matching the satisfying card-to-shell proportion of the Sunfade study.
- The logo sits above a quiet micro-line: `stories for your circle`.
- The reserved status row is `unseen` + `7 stories` with a small 4px dot (3px in Sunfade).
- Story-card radii are 27px dark / 28px light.
- The center stack moves down 4px as a group, while the internal author plate stays 10px from the card edge.
- The carousel shadow is stronger than surrounding chrome, but still restrained.
- The dock outer radius is 29px—slightly less pill-like—and its bottom margin is 22px.
- The author handle moved below the card: `@maya.bsky.social` on the left and `3 comments` on the right.
- The card and internal author plate sit four pixels lower than the preceding pass.

## Grain rule

Use tighter, finer grain directly on each scene, dock, avatar, and selected control. Do not place a full-phone texture overlay over multiple components; stacked overlays blur component boundaries.

## HTML-only workflow

- Live files: `index.html`, `styles.css`, `alternate-palette-draft.html`
- Immutable checkpoints: `iterations/`
- Penpot direction work is archival and intentionally not synchronized.
- The comparison declares `color-scheme: light only` to prevent browser dark-mode heuristics from recoloring the studies.

## Iteration saving

Before the next visual pass, copy the three live HTML/CSS files into a new numbered folder and update `iterations/README.md`. Never overwrite an existing checkpoint.

Before production work, translate approved values into measured tokens, update the relevant design spec, refresh previews/tests, and refresh screenshot baselines from the Linux CI artifact.
