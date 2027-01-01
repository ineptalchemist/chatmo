// D45 landing interactive runtime: 4-palette switcher (backed by
// window.__chatmoTheme) and 3-story interactive showcase with horizontal story
// swipe/pips and 42% vertical card-lift underlay chat preview.
import { registerPageRuntime } from '../layouts/page-runtime';

interface ChatmoThemeApi {
  getPalette(): string;
  setPalette(name: string): void;
}

interface PreviewComment {
  author: string;
  time: string;
  msg: string;
}

interface PreviewStory {
  cls: string;
  html: string;
  time: string;
  avatar: string;
  tone: 'rose' | 'iris' | 'foam' | 'gold';
  author: string;
  title: string;
  comments: PreviewComment[];
}

const PREVIEWS: readonly PreviewStory[] = [
  {
    cls: 'scene scene--one',
    html: '<span class="sun"></span><span class="monolith"></span><span class="hill hill--back"></span><span class="hill hill--front"></span><span class="star star--one"></span><span class="star star--two"></span>',
    time: '3h',
    avatar: 'M',
    tone: 'rose',
    author: 'maya',
    title: 'golden hour walk',
    comments: [
      { author: 'sol', time: '2m', msg: 'wait where is this, looks so nice' },
      { author: 'noor', time: '9m', msg: "omw if you're still out" },
      { author: 'kit', time: '18m', msg: 'grabbing coffee after?' },
    ],
  },
  {
    cls: 'scene scene--four',
    html: '<span class="tide-moon tide-moon--large"></span><span class="tide-moon tide-moon--small"></span><span class="orbital-craft"></span><span class="craft-trail"></span><span class="tide-horizon"></span><span class="tide-water"></span><span class="tide-band tide-band--one"></span><span class="tide-band tide-band--two"></span><span class="tide-band tide-band--three"></span><span class="tide-reflection tide-reflection--wide"></span><span class="tide-reflection tide-reflection--narrow"></span><span class="star star--one"></span>',
    time: '8h',
    avatar: 'K',
    tone: 'gold',
    author: 'kit',
    title: 'twin-moon tide',
    comments: [
      { author: 'noor', time: '11m', msg: 'heading down to the water in 10' },
      { author: 'ren', time: '24m', msg: "so glad we didn't stay in tonight" },
      { author: 'maya', time: '31m', msg: 'save me a spot!!' },
    ],
  },
  {
    cls: 'scene scene--three',
    html: '<span class="moon"></span><span class="stem stem--one"></span><span class="stem stem--two"></span><span class="leaf leaf--one"></span><span class="leaf leaf--two"></span><span class="spark sparkle--one"></span>',
    time: '6h',
    avatar: 'N',
    tone: 'iris',
    author: 'noor',
    title: 'tiny greenhouse bloom',
    comments: [
      { author: 'maya', time: '19m', msg: 'it finally bloomed!!' },
      { author: 'leo', time: '27m', msg: 'okay you officially have a green thumb' },
      { author: 'sol', time: '42m', msg: 'gonna need a cutting of this asap' },
    ],
  },
];

function themeApi(): ChatmoThemeApi | undefined {
  return (window as unknown as { __chatmoTheme?: ChatmoThemeApi }).__chatmoTheme;
}

function syncPaletteDots(doc: Document): void {
  const active = themeApi()?.getPalette() ?? doc.documentElement.dataset.palette ?? 'pearl-dark';
  for (const btn of doc.querySelectorAll<HTMLButtonElement>('[data-landing-palette]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.landingPalette === active));
  }
}

function mountShowcase(doc: Document): void {
  const viewport = doc.getElementById('showcase-viewport');
  const card = doc.getElementById('showcase-card');
  if (!viewport || !card || viewport.dataset.showcaseBound === 'true') return;
  viewport.dataset.showcaseBound = 'true';

  let current = 0;
  let chatOpen = false;
  let startX: number | null = null;
  let startY: number | null = null;
  let axis: 'x' | 'y' | null = null;
  let wheelLock = 0;

  const setChatOpen = (open: boolean): void => {
    chatOpen = Boolean(open);
    viewport.dataset.chatOpen = String(chatOpen);
    viewport.classList.remove('is-revealing-chat');
    card.style.removeProperty('--preview-chat-y');
  };

  const renderPreview = (idx: number): void => {
    current = (idx + PREVIEWS.length) % PREVIEWS.length;
    const p = PREVIEWS[current];
    const scene = doc.getElementById('showcase-scene');
    if (scene) {
      scene.className = p.cls;
      scene.innerHTML = p.html;
    }
    const setText = (id: string, text: string) => {
      const el = doc.getElementById(id);
      if (el) el.textContent = text;
    };
    setText('showcase-time', p.time);
    setText('showcase-avatar', p.avatar);
    const showcaseAvatar = doc.getElementById('showcase-avatar');
    if (showcaseAvatar) showcaseAvatar.dataset.avatarTint = p.tone;
    setText('showcase-author', p.author);
    setText('showcase-title', p.title);
    setText('showcase-chat-meta', `${p.comments.length} comments`);
    setText(
      'showcase-caption',
      `tap for chat \u00b7 ${current + 1} / ${PREVIEWS.length}`,
    );

    const list = doc.getElementById('showcase-chat-list');
    if (list) {
      list.replaceChildren(
        ...p.comments.map((c) => {
          const li = doc.createElement('li');
          li.className = 'showcase-tray__item';
          const row = doc.createElement('div');
          row.className = 'showcase-tray__row';
          const strong = doc.createElement('strong');
          strong.textContent = c.author;
          const time = doc.createElement('span');
          time.textContent = c.time;
          row.append(strong, time);
          const msg = doc.createElement('p');
          msg.className = 'showcase-tray__msg';
          msg.textContent = c.msg;
          li.append(row, msg);
          return li;
        }),
      );
    }

    for (const pip of doc.querySelectorAll<HTMLButtonElement>('[data-preview-index]')) {
      pip.setAttribute('aria-pressed', String(Number(pip.dataset.previewIndex) === current));
    }
  };

  for (const pip of doc.querySelectorAll<HTMLButtonElement>('[data-preview-index]')) {
    pip.addEventListener('click', () => {
      setChatOpen(false);
      renderPreview(Number(pip.dataset.previewIndex));
    });
  }

  card.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startX = e.clientX;
    startY = e.clientY;
    axis = null;
    try {
      card.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointers
    }
  });

  card.addEventListener('pointermove', (e: PointerEvent) => {
    if (startX === null || startY === null) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      axis = Math.abs(dx) > Math.abs(dy) * 1.08 ? 'x' : 'y';
      if (axis === 'x' && chatOpen) {
        axis = null;
        return;
      }
      viewport.classList.add('is-dragging');
      if (axis === 'y') viewport.classList.add('is-revealing-chat');
    }
    if (axis === 'x') {
      card.style.setProperty('--preview-drag-x', `${Math.max(-130, Math.min(130, dx))}px`);
    } else if (axis === 'y') {
      const base = chatOpen ? -42 : 0;
      const pct = Math.max(-46, Math.min(4, base + (dy / Math.max(viewport.clientHeight, 1)) * 100));
      card.style.setProperty('--preview-chat-y', `${pct}%`);
    }
  });

  const finishDrag = (e: PointerEvent) => {
    if (startX === null || startY === null) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const lockedAxis = axis;
    startX = null;
    startY = null;
    axis = null;
    viewport.classList.remove('is-dragging', 'is-revealing-chat');
    card.style.removeProperty('--preview-drag-x');
    card.style.removeProperty('--preview-chat-y');

    if (lockedAxis === 'x') {
      if (dx <= -42) renderPreview(current + 1);
      else if (dx >= 42) renderPreview(current - 1);
    } else if (lockedAxis === 'y') {
      if (!chatOpen && dy <= -36) setChatOpen(true);
      else if (chatOpen && dy >= 36) setChatOpen(false);
    } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      setChatOpen(!chatOpen);
    }
  };

  card.addEventListener('pointerup', finishDrag);
  card.addEventListener('pointercancel', finishDrag);

  card.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setChatOpen(false);
      renderPreview(current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setChatOpen(false);
      renderPreview(current - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setChatOpen(!chatOpen);
    } else if (e.key === 'ArrowDown' || e.key === 'Escape') {
      if (chatOpen) {
        e.preventDefault();
        setChatOpen(false);
      }
    }
  });

  viewport.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const now = Date.now();
      if (now < wheelLock) return;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) {
        const delta = Math.abs(e.deltaX) > 4 ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 16) return;
        e.preventDefault();
        setChatOpen(false);
        renderPreview(current + (delta > 0 ? 1 : -1));
        wheelLock = now + 320;
      } else if (!chatOpen && e.deltaY > 18) {
        e.preventDefault();
        setChatOpen(true);
        wheelLock = now + 320;
      } else if (chatOpen && e.deltaY < -18) {
        const list = doc.getElementById('showcase-chat-list');
        if (!list || list.scrollTop <= 0) {
          e.preventDefault();
          setChatOpen(false);
          wheelLock = now + 320;
        }
      }
    },
    { passive: false },
  );
}

export function initLoginLanding(): void {
  registerPageRuntime('login-landing', (doc) => {
    doc.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const paletteBtn = target?.closest<HTMLButtonElement>('[data-landing-palette]');
      if (paletteBtn?.dataset.landingPalette) {
        const api = themeApi();
        if (api) {
          api.setPalette(paletteBtn.dataset.landingPalette);
        } else {
          doc.documentElement.dataset.palette = paletteBtn.dataset.landingPalette;
        }
        syncPaletteDots(doc);
      }
    });

    const mount = () => {
      syncPaletteDots(doc);
      mountShowcase(doc);
    };

    doc.addEventListener('astro:page-load', mount);
    window.addEventListener('chatmo:palette-change', () => syncPaletteDots(doc));
  });

  syncPaletteDots(document);
  mountShowcase(document);
}
