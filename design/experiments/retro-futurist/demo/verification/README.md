# Verification

Run the local preview from the repository root first:

```sh
nix develop -c python3 -m http.server 4173 --bind 127.0.0.1 --directory "$PWD"
```

Then run:

```sh
nix develop -c node design/experiments/retro-futurist/demo/verification/story-expanded.mjs
nix develop -c node design/experiments/retro-futurist/demo/verification/story-gestures.mjs
nix develop -c pnpm check
nix develop -c pnpm test
```

The browser scripts use the repository's Playwright installation and target the local blueprint at `http://127.0.0.1:4173`. They cover:

- 320×844, 390×844, 720×900 and 1440×900 geometry
- dialog open/close, arrows, dots, keyboard, Escape and backdrop behavior
- touch/pen swipe carousel behavior and vertical underlay-chat gestures
- laptop touchpad wheel and Shift+wheel mouse compatibility
- mouse click-drag remaining disabled
- focus restoration, chat-list keyboard scrolling and reduced motion
- reply, gesture and chat wiring events
- zero document overflow and browser console/page errors

Override the Chromium binary if needed with `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium`.

The scripts are intentionally standalone blueprint checks; they do not replace the repository's production unit/e2e suites.
