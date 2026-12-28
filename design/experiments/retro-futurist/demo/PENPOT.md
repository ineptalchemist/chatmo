# Penpot authorities and lookup

There are two distinct design sources in this project. Do not silently merge them.

## Blueprint authority for this experiment

The active visual authority for `design/experiments/retro-futurist/demo/` is the recovered final direction in:

- **File:** `Chatmo — UI System`
- **Penpot file UUID:** `e7772416-37f3-8062-8009-29a0a02fcd3c`
- **Shared core:** `Chatmo Core`
- **Themes:** Pearl-nebula dark/light and Sunfade dark/light
- **Final-direction components:** 11 linked components in the active file
- **Last verified checkpoint:** `story-time-pill / rounded / 2026-12-27`
- **Last verified Penpot revision:** `498`
- **Validation at that checkpoint:** zero errors
- **Offline export snapshot:** `design/penpot-exports/chatmo-ui-system/` (revision `498`; per-board SVG/PNG, `manifest.json`, `library.json`, and refresh notes; use when Penpot MCP is unavailable)

Use the file UUID as the canonical lookup key if the Penpot MCP is connected. `penpotMgmt.getFile('e7772416-37f3-8062-8009-29a0a02fcd3c')` opens the authoritative file; prefer `penpot.location.href` from the live session rather than guessing an instance URL.

The locally recoverable implementation references are:

- `demo/index.html`: shared shell, all destinations, dialog structure and semantic seams
- `demo/styles.css`: shell chrome, card geometry and palette tokens
- `demo/scenes.css`: deliberately swappable approximate story artwork
- `demo/story-expanded.css`: expanded viewer, gesture motion and underlay chat
- `iterations/07-live-penpot-components/`: exact live `01 Components` wordmark/profile extraction
- `iterations/08-final-direction-art-study/`: immutable final-direction visual checkpoint
- `iterations/README.md`: visual-development chronology

## Production design-system reference

The repository's settled production implementation contract is a different source:

- **Repository:** `ineptalchemist/yapchat-design`
- **GitHub label in docs:** `chatmo-design` (the repository has also been called Yapchat in internal references)
- **Penpot file:** `Yapchat App Design`
- **Penpot file UUID:** `f432ccc7-88a4-805f-8009-22004a5fd37f`
- **Versioned exports:** `design/versions/v1` through `v1.8`
- **Authority pages:** mobile `v1.7`; desktop `07 Desktop v2` / `v1.8`
- **Project lookup:** `docs/design.md`

That production source is useful for app-level constraints and existing product behavior, but the Neon pass described in `HANDOFF_NEON.md` should preserve the recovered retro-futurist experiment as the visual authority and improve it in place.

## Access note

The Penpot plugin was not connected when this handoff was written, so a fresh session should use the UUID above through `penpotMgmt` or ask the user to reopen the file. Do not fabricate a Penpot web URL; retrieve `penpot.location.href` from the connected live session.
