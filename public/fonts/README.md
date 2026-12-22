# Self-hosted fonts

The v1.7 design uses two OFL monospace families (D22). Both are self-hosted as
unsubsetted woff2; the app makes no external font or CDN requests at runtime.

| File | Family | CSS weight | Source (Google Fonts, official OFL directory) | woff2 sha256 |
|---|---|---|---|---|
| `SpaceMono-Bold.woff2` | Space Mono | 700 | <https://raw.githubusercontent.com/google/fonts/main/ofl/spacemono/SpaceMono-Bold.ttf> | `aa90806275743a460cb47b707d975c27358473cd6068bba1d4c62d13d747b120` |
| `DMMono-Regular.woff2` | DM Mono | 400 | <https://raw.githubusercontent.com/google/fonts/main/ofl/dmmono/DMMono-Regular.ttf> | `8bf6fa1c275a47b29bcff0f49d430e64e556becf80c7b26b9bfcdcafc6e5cc60` |
| `DMMono-Medium.woff2` | DM Mono | 500 | <https://raw.githubusercontent.com/google/fonts/main/ofl/dmmono/DMMono-Medium.ttf> | `fc14c1295b7a791159854809e0ae0a5a9a2d165729b96e3f7e3ac51a6fe4e7e3` |

Upstream directories and licences (retrieved 2026-12-22):

- Space Mono: <https://github.com/google/fonts/tree/main/ofl/spacemono> -
  SIL Open Font License 1.1 (`OFL-SpaceMono.txt`, from
  <https://raw.githubusercontent.com/google/fonts/main/ofl/spacemono/OFL.txt>).
- DM Mono: <https://github.com/google/fonts/tree/main/ofl/dmmono> -
  SIL Open Font License 1.1 (`OFL-DMMono.txt`, from
  <https://raw.githubusercontent.com/google/fonts/main/ofl/dmmono/OFL.txt>).

The upstream TTFs were converted to woff2 with `fonttools ttLib.woff2 compress`
(fontTools 4.69.1) without subsetting. The `@font-face` rules live at the top of
`src/styles/global.css`; `src/layouts/Base.astro` preloads the wordmark font.

## Weights

- **Space Mono 700** (Bold) is used only for the `yapchat` wordmark
  (provisional stand-in, D2/D22).
- **DM Mono upstream ships 300 (Light), 400 (Regular) and 500 (Medium) only.**
  This repo carries 400 and 500. The design tokens keep `weightBold: 700`;
  `global.css` maps that 700 weight (and 600-700 requests) onto the Medium
  (500) face through a 700 `@font-face` alias, so bold text uses the heaviest
  published glyphs without synthetic emboldening and 500/700 render
  identically. Light (300) is not included because nothing uses it.
