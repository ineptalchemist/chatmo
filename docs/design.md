# Visual Design

Status: settled

> Superseded in parts by D17/D18: the nav is now Stories (`/stories`) and
> Friends (`/friends`) only, `/` redirects signed-in viewers to `/stories`,
> and the Feed / Members / New post surfaces described below are dormant (not
> linked, still compilable). The token and component guidance here still
> stands.

This document records the v1 visual direction for yapchat so implementation (#20: base layout, CSS tokens, and Astro component split) can proceed without re-deciding typography, colour, spacing, or page layouts.

## 1. Mood and Principles

**Mood:** A warm, casual **neighbourhood clubhouse** — friendly, grounded, and unhurried, not corporate or algorithmic. It should feel like a community bulletin board and living room, not a social-media growth funnel.

**Design principles:**

1. **Legibility first.** Warm paper tones, generous line height, and a single `<= 40rem` reading column keep posts and member lists effortless to scan.
2. **Zero external dependencies.** System fonts and a handful of CSS custom properties only. No webfonts, no third-party CDNs, no tracking — private by construction and deterministic for screenshot tests.
3. **Exclusivity made visible.** The UI feels self-contained and local to the space. There are no public-network metrics (follower counts, like counters, reposts) or Bluesky cross-post chrome.
4. **Deliberate empty and error states.** New spaces, expired stories, and validation errors each get a clear, calm message and next step rather than blank space or raw browser errors.
5. **Server-first, progressive.** Astro SSR renders complete, usable HTML on every route. Interactivity relies on standard HTML forms and minimal CSS, with zero client-side JS framework.

---

## 2. Typography

No webfonts. Use the platform's native UI sans-serif for prose and controls, and native monospace for AT Protocol identifiers (`did:plc:...`, `did:web:...`) and machine timestamps.

### Font stacks

```css
--font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
  Helvetica, Arial, sans-serif;
--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
  "Liberation Mono", monospace;
```

### Type scale

Root font size is the browser default (`1rem` = `16px`).

| Token | Size | Line-height | Weight | Font | Used for |
|---|---:|---:|---:|---|---|
| `--text-xl` | `1.5rem` | `1.25` | `700` | `--font-sans` | Page `<h1>` (Feed, Stories, Members, New post, yapchat) |
| `--text-lg` | `1.125rem` | `1.35` | `600` | `--font-sans` | Section `<h2>`, empty-state headings |
| `--text-base` | `1rem` | `1.55` | `400` | `--font-sans` | Post body text, form inputs, primary copy |
| `--text-sm` | `0.875rem` | `1.4` | `400` / `500` | `--font-sans` | Top nav links, buttons, secondary descriptions, alerts |
| `--text-xs` | `0.75rem` | `1.3` | `500` | `--font-sans` / `--font-mono` | Timestamps, truncated DIDs, role badges, story captions meta |

---

## 3. Colour Tokens

Six core CSS custom properties define the palette, with semantic helpers (`--accent-ink`, `--danger`, `--danger-bg`, `--border-strong`, `--focus`) for accessible button text, `role="alert"` banners, form-control boundaries and focus rings. Light mode is the default; dark mode activates automatically via `@media (prefers-color-scheme: dark)`.

```css
:root {
  color-scheme: light dark;

  /* Core 6 tokens */
  --bg: #faf7f2;       /* Warm linen paper */
  --surface: #ffffff;  /* Crisp card / form surface */
  --text: #1f1d1a;     /* Warm charcoal ink */
  --muted: #5c564e;    /* Warm stone secondary text */
  --accent: #a8431f;   /* Terracotta / brick */
  --border: #dfd7cb;   /* Warm sand hairline */

  /* Semantic helpers */
  --accent-ink: #ffffff;
  --danger: #a62626;
  --danger-bg: #fdf2f2;
  --border-strong: #857c70; /* Control boundaries: inputs, buttons, cards (>= 3:1) */
  --focus: var(--accent);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #171512;       /* Warm espresso */
    --surface: #211e1a;  /* Elevated warm slate */
    --text: #f2ede4;     /* Warm off-white */
    --muted: #b5aca0;    /* Warm sand muted text */
    --accent: #e07a52;   /* Soft terracotta / apricot */
    --border: #36312b;   /* Subtle warm border */

    --accent-ink: #171512;
    --danger: #f08080;
    --danger-bg: #2e1b1b;
    --border-strong: #857b6e; /* Control boundaries: inputs, buttons, cards (>= 3:1) */
    --focus: var(--accent);
  }
}
```

### Contrast verification (WCAG 2.1 AA)

Target: `>= 4.5:1` for normal body/muted text, `>= 3:1` for large text and UI component boundaries (`--border-strong`). `--border` is a decorative hairline (below 3:1) and never the only boundary of a control.

| Pair | Light ratio | Dark ratio | Status |
|---|---:|---:|---|
| `--text` on `--bg` | `15.7:1` | `15.6:1` | Pass (AAA) |
| `--text` on `--surface` | `16.8:1` | `14.2:1` | Pass (AAA) |
| `--muted` on `--bg` | `6.78:1` | `8.14:1` | Pass (AA/AAA) |
| `--muted` on `--surface` | `7.25:1` | `7.42:1` | Pass (AAA) |
| `--accent` on `--bg` (links) | `5.63:1` | `6.14:1` | Pass (AA) |
| `--accent` on `--surface` (links) | `6.02:1` | `5.60:1` | Pass (AA) |
| `--accent-ink` on `--accent` (buttons) | `6.02:1` | `6.14:1` | Pass (AA) |
| `--danger` on `--danger-bg` (alerts) | `~6.5:1` | `~6.1:1` | Pass (AA) |
| `--border-strong` on `--bg` (control boundaries) | `3.84:1` | `4.39:1` | Pass (AA non-text) |
| `--border-strong` on `--surface` (control boundaries) | `4.11:1` | `4.00:1` | Pass (AA non-text) |

---

## 4. Spacing, Radius, Border, Focus, and Elevation

```css
:root {
  /* Layout */
  --measure: 40rem; /* 640px max single-column width */

  /* Spacing (4px base) */
  --space-1: 0.25rem;  /*  4px */
  --space-2: 0.5rem;   /*  8px */
  --space-3: 0.75rem;  /* 12px */
  --space-4: 1rem;     /* 16px */
  --space-5: 1.5rem;   /* 24px */
  --space-6: 2rem;     /* 32px */

  /* Radius */
  --radius-sm: 0.375rem; /*  6px: inputs, buttons, badges */
  --radius-md: 0.625rem; /* 10px: cards, alerts, story frames */
  --radius-full: 9999px; /* pills, avatar chips, story rings */

  /* Border & Elevation */
  --border-width: 1px;
  --shadow-overlay: 0 4px 20px rgb(0 0 0 / 0.14);

  /* Focus */
  --focus-ring: 2px solid var(--focus);
  --focus-offset: 2px;
}
```

- **Cards & containers** use `border: var(--border-width) solid var(--border)` on `--surface` with `border-radius: var(--radius-md)` and `0` box-shadow.
- **Form controls** (inputs, textareas, buttons, focusable rows) use `border: var(--border-width) solid var(--border-strong)`; `--border` is decorative only (cards, dividers, chip rings).
- **Elevation** is reserved for overlays (such as an expanded story viewer modal/panel) using `--shadow-overlay`.

---

## 5. Layouts and Surfaces

All pages share a centered single-column shell (`max-width: var(--measure); margin-inline: auto; padding: var(--space-4)`).

### 5.1 Shell, Navigation, and Signed-in Indicator

Top bar sits above `<main>` on every authenticated page (`/feed`, `/stories`, `/members`, `/post`).

```text
+------------------------------------------------------------------+
| yapchat                                       did:plc:p4n7...r6yf |
| [Feed]  [Stories]  [Members]  [+ New post]                       |
+------------------------------------------------------------------+
```

- **Brand:** `yapchat` links to `/`, `font-weight: 700`, `--text`.
- **Signed-in indicator:** Mono truncated DID (`--text-xs`, `--muted`) on the right; wraps cleanly below on narrow screens. Full DID exposed via `title` attribute.
- **Primary nav:** Horizontal flex list with `gap: var(--space-2)`, `flex-wrap: wrap`. Active route gets `color: var(--accent); font-weight: 600` and `aria-current="page"`. `+ New post` is styled as a subtle pill or primary accent link.

### 5.2 Home / Sign-in (`/`)

```text
+------------------------------------------------------------------+
| yapchat                                                          |
| A local community on the Atmosphere.                             |
|                                                                  |
|  +------------------------------------------------------------+  |
|  | Atmosphere handle                                          |  |
|  | [ you.bsky.social                                        ] |  |
|  | [ Sign in ]                                                |  |
|  +------------------------------------------------------------+  |
|                                                                  |
|  Members-only space. Posts stay inside this community.           |
+------------------------------------------------------------------+
```

- When signed out: centered card with handle input (`placeholder="you.bsky.social"`, `aria-label="Atmosphere handle"`), primary `--accent` submit button, and a one-line exclusivity note in `--muted`.
- When signed in: shows the standard top nav and quick links to Feed, Stories, Members, and New post (or redirects/invites into `/feed`).

### 5.3 Feed (`/feed`)

Includes the **story ring** at the top (`docs/ux.md:21`), followed by the chronological post card list.

```text
+------------------------------------------------------------------+
| yapchat                                       did:plc:p4n7...r6yf |
| [Feed*]  [Stories]  [Members]  [+ New post]                      |
+------------------------------------------------------------------+
|  Stories                                                         |
|  ( + )   (( P4 ))   (( Q3 ))                                     |
|   Add     p4n7..     q3w5..                                      |
+------------------------------------------------------------------+
|  +------------------------------------------------------------+  |
|  | [K7]  did:plc:k72m...yf2a · Dec 17, 16:05                  |  |
|  |                                                            |  |
|  | Welcome to the neighbourhood space. Say hello in the feed! |  |
|  +------------------------------------------------------------+  |
|                                                                  |
|  +------------------------------------------------------------+  |
|  | [P4]  did:plc:p4n7...r6yf · Dec 17, 18:40                  |  |
|  |                                                            |  |
|  | Bringing soup to the Saturday market table. Come by if     |  |
|  | you are around.                                            |  |
|  +------------------------------------------------------------+  |
+------------------------------------------------------------------+
```

- **Author identity:** Until handle resolution is wired in, DIDs are long (`did:plc:k72mqx4v5tz2b3n7w6r4yf2a`). Each author gets:
  - A 2-character **initial chip** (`2rem` circle, `--bg` fill, `--border` ring, uppercase first two chars after `did:plc:` or `did:web:`, e.g. `K7`, `P4`).
  - **Truncated mono DID** (`did:plc:p4n7…r6yf` — first 12 chars + `…` + last 4 chars), with full DID in `title` and `aria-label`.
- **Timestamp:** `--text-xs`, `--muted`, `--font-mono`, inside `<time datetime="...">`.
- **Post text:** `--text-base`, `white-space: pre-wrap`, `overflow-wrap: anywhere` (prevents long URLs from breaking the column).
- **Empty state:**
  ```text
  +----------------------------------------------------------------+
  |                      Nothing here yet                          |
  |        Be the first neighbour to say hello in the space.       |
  |                      [ Write the first post ]                  |
  +----------------------------------------------------------------+
  ```

### 5.4 Compose Post (`/post`)

```text
+------------------------------------------------------------------+
| New post                                                         |
|                                                                  |
|  [!] Write something first.         <-- role="alert" if error    |
|                                                                  |
|  +------------------------------------------------------------+  |
|  | What's happening in the neighbourhood?                     |  |
|  |                                                            |  |
|  |                                                            |  |
|  +------------------------------------------------------------+  |
|  Up to 3,000 characters. Visible to space members only.          |
|                                                                  |
|  [ Post ]   Cancel                                               |
+------------------------------------------------------------------+
```

- `<textarea>` spans `width: 100%`, `min-height: 8rem`, `resize: vertical`, `maxlength="3000"`.
- Primary button (`Post`): `--accent` background, `--accent-ink` text, `min-height: 2.75rem` (44px tap target). Secondary `Cancel` link returns to `/feed`.

### 5.5 Stories (`/stories`)

Covers the **story ring**, **compose form**, **story viewer**, and **expired/empty state**.

**Stories page & compose:**
```text
+------------------------------------------------------------------+
| Stories (24 hours)                                               |
|                                                                  |
|  +------------------------------------------------------------+  |
|  | Share a story                                              |  |
|  | [ Choose image (JPEG, PNG, WebP) ]                         |  |
|  | [ Caption (optional)                                     ] |  |
|  | [ Post story ]                                             |  |
|  +------------------------------------------------------------+  |
|                                                                  |
|  Active                                                          |
|  (( P4 ))  Morning fog over the community garden · expires 06:00 |
|  (( Q3 ))  Fresh loaves at the corner bakery     · expires 14:00 |
+------------------------------------------------------------------+
```

- **Story ring:** Circular `3.25rem` (52px) thumbnails/chips.
  - **Unread / active:** `2px solid var(--accent)` outer ring with `2px` `--bg` gap.
  - **Viewed (local state):** `2px solid var(--border)` outer ring.
- **Story viewer layout:**
  ```text
  +----------------------------------------------------------------+
  | [========] [--------]                       expires 06:00  [X] |
  | [P4] did:plc:p4n7...r6yf                                       |
  |----------------------------------------------------------------|
  |                                                                |
  |                        < Story Image >                         |
  |                     (aspect-ratio: 4/5)                        |
  |                                                                |
  |----------------------------------------------------------------|
  | Morning fog over the community garden                          |
  | [ < Prev ]                                          [ Next > ] |
  +----------------------------------------------------------------+
  ```
  - Image uses `object-fit: contain` on a `--surface` or dark frame so aspect ratios never crop unexpectedly.
  - Caption sits cleanly below (or over a subtle bottom scrim) in `--text-sm`.
  - Tap left/right or use `< Prev` / `Next >` buttons (keyboard `ArrowLeft`, `ArrowRight`, `Escape`).
- **Expired / empty state:**
  - If a linked story has `expiresAt <= now`: calm card `"This story has expired"` with link back to `/stories` or `/feed`.
  - If no active stories: `"No active stories right now. Share a photo that lasts 24 hours."`

### 5.6 Members (`/members`)

Matches `SpaceMember = { did: string, read: boolean, write: boolean }`.

```text
+------------------------------------------------------------------+
| Members                                                          |
| Admission is an allowlist managed by the admin (D6).             |
|                                                                  |
|  +------------------------------------------------------------+  |
|  | [K7]  did:plc:k72mqx4v5tz2b3n7w6r4yf2a          [ Writer ] |  |
|  +------------------------------------------------------------+  |
|  | [P4]  did:plc:p4n7w3x2q6z5v4b3m2k7r6yf          [ Writer ] |  |
|  +------------------------------------------------------------+  |
|  | [Y8]  did:plc:y8z2a4b6c8d2e4f6g8h2j4k6          [ Reader ] |  |
|  +------------------------------------------------------------+  |
+------------------------------------------------------------------+
```

- **Role / capability badge:** Derived from `{ read, write }`:
  - `read && write` -> `Writer` (accent-tinted or neutral strong pill)
  - `read && !write` -> `Reader` (muted outline pill)
  - `!read && !write` -> `No access` (muted pill)
- **DID display:** Full mono DID on `>= 40rem` if it fits, or middle-truncated on narrow screens (`overflow-wrap: anywhere` fallback, never overflowing the card).
- **Empty state:** `"No members listed yet."` inside a bordered empty-state card.

### 5.7 Alerts, Errors, and Loading States

- **Alert / error (`role="alert"`):**
  - Background: `var(--danger-bg)`, border: `1px solid var(--danger)`, text: `var(--danger)`, `border-radius: var(--radius-md)`, `padding: var(--space-3) var(--space-4)`, `font-size: var(--text-sm)`.
- **Loading / pending:**
  - Server-rendered HTML arrives complete, so no client spinners are needed for initial load.
  - Form submissions use standard HTML `POST`; buttons may show `[disabled]` styling (`opacity: 0.65; cursor: not-allowed`) if enhanced.

---

## 6. Responsive Behaviour and Accessibility

- **Mobile-first (`320px`+):** Single column with `1rem` horizontal gutter. Navigation wraps cleanly without a hamburger drawer. All interactive targets (nav links, buttons, story ring items) meet `min-height: 2.75rem` (`44px`) or `44x44px` hit area.
- **Focus:** Every interactive element uses `:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }`. Include a visually-hidden `Skip to content` link targeting `<main id="main">`.
- **Contrast:** All text meets WCAG 2.1 AA and control boundaries use `--border-strong` (`>= 3:1`) in both light and dark modes (see section 3).
- **Reduced motion:**
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }
  ```
- **No layout shift (CLS = 0):** Story thumbnails have fixed `width` and `height` (`3.25rem` / `52px`); story viewer images reserve `aspect-ratio: 4 / 5`; all content is SSR-rendered.

---

## 7. Components for #20 and Non-Goals

### Proposed Astro component split

| File | Props | Responsibility |
|---|---|---|
| `src/styles/tokens.css` | — | CSS custom properties (colour, type, spacing, radius, focus) |
| `src/styles/global.css` | — | Reset, base typography, `.container`, `:focus-visible`, reduced-motion |
| `src/layouts/Base.astro` | `title: string`, `did?: string`, `activeNav?: 'feed' \| 'stories' \| 'members' \| 'post'` | HTML shell, meta viewport, stylesheet imports, skip link, `<Nav />`, `<main>` |
| `src/components/Nav.astro` | `did?: string`, `activeNav?: string` | Top bar, brand link, nav links, signed-in `<DidBadge />` |
| `src/components/DidBadge.astro` | `did: string`, `truncate?: boolean` | 2-char initial chip + mono DID (`title` has full DID) |
| `src/components/PostCard.astro` | `repo: string`, `rkey: string`, `text: string`, `createdAt: string` | Single feed post card |
| `src/components/StoryRing.astro` | `stories: StoryItem[]`, `showAdd?: boolean` | Horizontal story ring strip |
| `src/components/StoryViewer.astro` | `stories: StoryItem[]`, `activeIndex?: number` | Story viewer frame, caption, prev/next, expired fallback |
| `src/components/MemberRow.astro` | `did: string`, `read: boolean`, `write: boolean` | Member row with `<DidBadge />` and `Writer`/`Reader` badge |
| `src/components/MemberList.astro` | `members: SpaceMember[]` | Member roster list with empty state |
| `src/components/EmptyState.astro` | `title: string`, `body: string`, `ctaLabel?: string`, `ctaHref?: string` | Consistent empty-state card |
| `src/components/Alert.astro` | `message: string` | `role="alert"` error banner |

### Explicit non-goals

- **No JS framework** (no React, Svelte, Vue, or hydration runtime).
- **No CSS framework** (no Tailwind, UnoCSS, Bootstrap).
- **No webfonts** or external asset requests.
- **No client-side router or state store.**
- **No public-network social chrome** (likes, reposts, follower counts, algorithmic sorting).

---

## 8. Follow-ups

Issue #20 (done) implemented `tokens.css`, `global.css`, `BaseLayoutBase.astro`, and the component split above across `index.astro`, `feed.astro`, `post.astro`, `stories.astro`, and `members.astro` using the exact tokens and layouts in this document. The story blob proxy (`src/pages/media/[repo]/[cid].ts`) and the deterministic screenshot checks (`e2e/gallery.spec.ts`, baselines in `e2e/__screenshots__/`, generated on Linux CI) are also done.

### Issues to file next

1. **Handle resolution cache (optional v1.x):** Resolve member DIDs to `@handle` server-side with caching so `DidBadge` can display handles alongside truncated DIDs.
