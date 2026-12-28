# Chatmo — UI System offline export

This directory is a read-only reference copy of the live Penpot design authority for the retro-futurist Chatmo blueprint. It exists so agents and contributors without Penpot MCP access can inspect the source geometry, tokens, components, modes, and final-direction boards.

The live Penpot file remains canonical for editing. Nothing in this export modified the live file.

## Source

- **File:** `Chatmo — UI System`
- **Penpot file UUID:** `e7772416-37f3-8062-8009-29a0a02fcd3c`
- **Exported revision:** `498`
- **Exported at:** `2026-12-28T11:05:35.694Z`
- **Authority:** active visual authority for `design/experiments/retro-futurist/demo/`, distinct from the older production `Yapchat App Design` source (`design/versions/v1`–`v1.8` and `docs/design/*`).
- **Structure:** 5 pages, 15 top-level boards, 5 token sets, 306 tokens, 11 components, 0 Penpot validation errors.

## What is here

| File / directory | Contents |
| --- | --- |
| `manifest.json` | Source UUID/revision, page/board map, board UUIDs, board rectangles, paths, token/component counts, and limitations. |
| `library.json` | Snapshot of the active file's token sets, themes, resolved token values, components, and validation result. |
| `svg/<page-slug>/<board-slug>.svg` | Per-board SVG generated from live Penpot markup, with the root viewBox cropped and normalised to the board rectangle. |
| `png/<page-slug>/<board-slug>.png` | 1× PNG previews rendered from the SVGs using the repository's `DM Mono` and `Space Mono` fonts. |

Page and board slugs are derived from the live Penpot names; exact UUIDs and dimensions are in `manifest.json`.

### Page map

- **00 · Start Here**
  - System / Component → route map (`960×440`)
  - Handoff / Artistic direction (`960×420`)
  - System / New project summary (`900×620`)
- **01 · Tokens / Core**
  - Tokens / Geometry (`760×1400`)
  - Tokens / Typography (`760×980`)
  - Tokens / Shared colours (`650×520`)
  - Tokens / Final additions (`650×560`)
- **02 · Tokens / Modes**
  - Mode / Chatmo Pearl · Dark (`560×920`)
  - Mode / Chatmo Pearl · Light (`560×920`)
  - Mode / Chatmo Sunfade · Dark (`560×920`)
  - Mode / Chatmo Sunfade · Light (`560×920`)
- **10 · Components / Final Direction**
  - Final Direction / Component sheet (`1700×2480`)
  - Responsive / 320–390–720 verification (`1700×1080`)
- **20 · Pages / Final Direction**
  - Stories / 390×844 / Final direction (`390×844`)
  - Interactive demo / 1440×900 / Final direction (`1440×900`)

## Known export limitations

- A native `.penpot` file or ZIP bundle could not be produced: `penpot.currentFile.export("penpot" | "zip")` fails in the connected Penpot 2.20.1-RC2 plugin runtime with `No matching clause:`. SVG/PNG per-board files plus `library.json` are the fallback references.
- The SVG export uses Penpot's `penpot.generateMarkup([board], {type: "svg"})` output and crops the root viewBox to the board rectangle. Shadows outside the board rectangle are therefore not included.
- The `Handoff / Artistic direction` board has children whose stored coordinates sit outside the board bounds (`boardY = -656`) in the live Penpot file with board clipping enabled. It therefore exports as an empty styled board, matching the clipped live board. The underlying text is still present on the page in Penpot and can be fixed in the live source if desired.
- The page-level non-board shapes (support notes and source labels) are listed under `otherTopLevelShapes` in `manifest.json` but are not exported as separate SVG files.

## Refresh procedure

1. Open the live file with the Penpot plugin/MCP session and confirm `penpot.currentFile.id === "e7772416-37f3-8062-8009-29a0a02fcd3c"` and record the current `revn` and `penpot.location.href`. Keep all operations read-only.
2. For each top-level board on each page, first call `await penpot.openPage(page)`, then in a subsequent plugin call generate the board markup with `penpot.generateMarkup([board], {type: "svg"})`.
3. Normalise each SVG root tag's `width`, `height`, and `viewBox` to the board's `x`, `y`, `width`, and `height` from the live shape data.
4. Render each SVG to PNG at 1× with Chromium/Playwright, loading `DMMono-Regular.woff2`, `DMMono-Medium.woff2`, and `SpaceMono-Bold.woff2` from `public/fonts/`.
5. Snapshot `penpot.library.local` tokens/themes/components and `penpot.currentFile.validate()` into `library.json`.
6. Update `manifest.json` (source revision/export time, page/board map, counts, paths) and this README if page names or structure change. Validate that every SVG contains the expected text markup and that every PNG matches its board dimensions.
