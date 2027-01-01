// D46 MessagesHub runtime shared by live /messages and /dev/messages-prototype: clicking a conversation card expands that
// card in place into a full chat panel. Geometry (height, width, track lift,
// micro-row height, chat fade) is driven from one synchronized rAF loop so the
// card bottom moves monotonically toward its dock-8px target and never
// overshoots. Collapse: bottom-right `<` button, click/tap outside the card,
// double click/tap, right back-swipe, or Escape. The shell's morphing dock posts text via
// `messages-hub:send`. Bundled via MessagesHub.astro; ClientRouter-safe with
// AbortController teardown.
import { registerPageRuntime } from '../layouts/page-runtime';
import { prefersReducedMotion } from '../layouts/smooth-scroll';
import { newSubmissionId } from '../../shared/story-submission';
import { matchesRecipientQuery, normalizeSearchText } from './compose-recipient-search';
import { submitMutation } from './mutation-client';
import {
  isDeleteResult,
  isSendResult,
  MESSAGE_GROUP_WINDOW_MS,
  MESSAGE_MUTATION_TIMEOUT_MS,
} from './messages-mutation';

export interface HubMessageData {
  id: string;
  text: string;
  own: boolean;
  groupStart: boolean;
  name: string;
  handle?: string;
  initial: string;
  tone: string;
  hasAvatar: boolean;
  relativeTime: string;
  absoluteTime: string;
  createdAt: string;
  pending?: boolean;
}

export interface HubConversationData {
  peerDid: string;
  name: string;
  meta: string;
  initial: string;
  tint: string;
  hasAvatar: boolean;
  action?: string;
  messages: HubMessageData[];
}

interface ViewerData {
  did: string;
  name: string;
  handle?: string;
  initial: string;
  tone: string;
  hasAvatar: boolean;
}

type SendState = 'pending' | 'sent' | 'failed';

interface HubRuntime {
  roots: Map<HTMLElement, AbortController>;
}

interface TapGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  axis: 'pending' | 'horizontal' | 'vertical';
  moved: boolean;
  velocityX: number;
}

interface SavedGeometry {
  width: number;
  height: number;
  radius: number;
  microHeight: number;
  microMarginTop: number;
  microPadBottom: number;
}

// Runtime fallbacks; the live values come from the .messages-hub design
// handles --messages-morph-dur (ms) and --messages-dock-gap (px) in
// MessagesHub.astro so agents can retune motion/spacing in CSS alone.
const MORPH_DURATION_MS = 400;
const EXPANDED_DOCK_GAP = 8;
const AXIS_THRESHOLD = 10;
const SWIPE_COLLAPSE_PX = 56;
const SEND_FAILED_COPY = "Couldn't send your message. Try again.";
const DELETE_FAILED_COPY = "Couldn't delete that message. Try again.";

function cssNumber(root: HTMLElement, property: string, fallback: number): number {
  const raw = getComputedStyle(root).getPropertyValue(property).trim();
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  // CSS minification can normalize `400ms` to `.4s`; keep durations in ms.
  if (!raw.endsWith('ms') && raw.endsWith('s')) return parsed * 1000;
  return parsed;
}

function hubRuntime(): HubRuntime {
  const win = window as typeof window & { __chatmoMessagesHubRuntime?: HubRuntime };
  return (win.__chatmoMessagesHubRuntime ??= { roots: new Map() });
}

const ABSOLUTE_TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

function bubbleEase(t: number): number {
  // Critically-damped spring step response, normalized to settle at t=1:
  // starts from rest and eases into the expanded bubble without overshoot.
  const s = clamp01(t);
  const k = 7;
  const raw = 1 - (1 + k * s) * Math.exp(-k * s);
  const end = 1 - (1 + k) * Math.exp(-k);
  return raw / end;
}

function smoothStep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function absoluteTime(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.valueOf())) return stamp;
  return ABSOLUTE_TIME_FORMAT.format(date);
}

function relativeTime(stamp: string): string {
  const created = Date.parse(stamp);
  if (!Number.isFinite(created)) return absoluteTime(stamp);
  const minutes = Math.floor(Math.max(0, Date.now() - created) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : absoluteTime(stamp);
}

function regroupConversation(conv: HubConversationData): void {
  let previous: HubMessageData | undefined;
  for (const message of conv.messages) {
    const previousMs = previous ? Date.parse(previous.createdAt) : Number.NaN;
    const currentMs = Date.parse(message.createdAt);
    const gap = currentMs - previousMs;
    const continuation =
      previous !== undefined &&
      previous.own === message.own &&
      Number.isFinite(gap) &&
      gap >= 0 &&
      gap <= MESSAGE_GROUP_WINDOW_MS;
    message.groupStart = !continuation;
    previous = message;
  }
}

function deleteLabel(text: string): string {
  const excerpt = text.length > 60 ? `${text.slice(0, 60)}…` : text;
  return `Delete message: ${excerpt}`;
}

function renderMessageItem(
  message: HubMessageData,
  peerDid: string,
  viewerDid: string,
  options: { live: boolean },
): HTMLLIElement {
  const li = document.createElement('li');
  li.className = [
    'chat-msg',
    message.own ? 'chat-msg--own' : '',
    message.groupStart ? 'chat-msg--group-start' : 'chat-msg--cont',
    message.pending ? 'chat-msg--pending' : '',
  ]
    .filter(Boolean)
    .join(' ');
  li.dataset.own = message.own ? 'true' : 'false';
  li.dataset.groupStart = message.groupStart ? 'true' : 'false';
  if (message.pending) {
    li.dataset.pendingSubmissionId = message.id;
    li.setAttribute('aria-busy', 'true');
  }

  if (message.groupStart) {
    const tone = message.tone || 'rose';
    const avatar = document.createElement('span');
    avatar.className = `chat-msg__avatar chat-msg__avatar--${tone}${message.hasAvatar ? '' : ' avatar-placeholder'}`;
    avatar.setAttribute('aria-hidden', 'true');
    if (message.hasAvatar) {
      const img = document.createElement('img');
      img.src = `/avatar/${encodeURIComponent(message.own ? viewerDid : peerDid)}`;
      img.alt = '';
      img.className = 'chat-msg__avatar-img';
      avatar.appendChild(img);
    } else {
      avatar.dataset.avatarTint = tone;
      avatar.textContent = message.initial;
    }
    li.appendChild(avatar);
  } else {
    const spacer = document.createElement('span');
    spacer.className = 'chat-msg__spacer';
    spacer.setAttribute('aria-hidden', 'true');
    li.appendChild(spacer);
  }

  const bubble = document.createElement('div');
  bubble.className = 'chat-msg__bubble';

  if (message.groupStart) {
    const meta = document.createElement('div');
    meta.className = 'chat-msg__meta';

    const identity = document.createElement('span');
    identity.className = 'chat-msg__identity';
    const name = document.createElement('span');
    name.className = 'chat-msg__name';
    name.textContent = message.name;
    identity.appendChild(name);
    if (message.handle) {
      const handle = document.createElement('span');
      handle.className = 'chat-msg__handle';
      handle.textContent = message.handle;
      identity.appendChild(handle);
    }

    const time = document.createElement('time');
    time.className = 'chat-msg__time';
    if (message.createdAt) time.dateTime = message.createdAt;
    if (message.absoluteTime) time.title = message.absoluteTime;
    time.textContent = message.relativeTime;

    meta.appendChild(identity);
    meta.appendChild(time);
    bubble.appendChild(meta);
  }

  const text = document.createElement('p');
  text.className = 'chat-msg__text';
  text.textContent = message.text;
  bubble.appendChild(text);
  if (options.live && message.own && !message.pending && message.id) {
    const remove = document.createElement('button');
    remove.className = 'chat-msg__delete';
    remove.type = 'button';
    remove.dataset.chatDelete = '';
    remove.dataset.rkey = message.id;
    remove.setAttribute('aria-label', deleteLabel(message.text));
    remove.textContent = 'delete';
    bubble.appendChild(remove);
  }
  li.appendChild(bubble);
  return li;
}

function setupHub(root: HTMLElement): void {
  const runtime = hubRuntime();
  if (runtime.roots.has(root)) return;

  const dataScript = root.querySelector<HTMLScriptElement>('script[data-messages-conversations]');
  if (!dataScript?.textContent) return;

  let conversations: HubConversationData[];
  try {
    conversations = JSON.parse(dataScript.textContent) as HubConversationData[];
  } catch {
    return;
  }
  if (!Array.isArray(conversations)) return;
  const live = root.dataset.hubLive === 'true';
  const viewerInfo: ViewerData = {
    did: root.dataset.viewerDid ?? '',
    name: root.dataset.viewerName || 'you',
    ...(root.dataset.viewerHandle ? { handle: root.dataset.viewerHandle } : {}),
    initial: root.dataset.viewerInitial || 'Y',
    tone: root.dataset.viewerTone || 'rose',
    hasAvatar: root.dataset.viewerHasAvatar === 'true',
  };
  const byDid = new Map(conversations.map((conv) => [conv.peerDid, conv]));
  for (const conv of conversations) regroupConversation(conv);

  const items = Array.from(root.querySelectorAll<HTMLLIElement>('.friend-item[data-peer-did]'));
  const rail = root.querySelector<HTMLElement>('.messages-hub__rail');
  const track = root.querySelector<HTMLElement>('.messages-hub__track');
  const micro = root.querySelector<HTMLElement>('.messages-hub__micro');
  const searchForm = root.querySelector<HTMLFormElement>('[data-hub-search]');
  const searchTrigger = root.querySelector<HTMLButtonElement>('[data-hub-search-trigger]');
  const searchInput = root.querySelector<HTMLInputElement>('[data-hub-search-input]');
  const searchClear = root.querySelector<HTMLButtonElement>('[data-hub-search-clear]');
  const searchEmpty = root.querySelector<HTMLElement>('[data-hub-search-empty]');
  const searchStatus = root.querySelector<HTMLElement>('[data-hub-search-status]');
  if (items.length === 0 || !rail || !track) return;

  const controller = new AbortController();
  const { signal } = controller;
  runtime.roots.set(root, controller);

  let state: 'list' | 'expanded' = 'list';
  let selectedDid = '';
  let activeItem: HTMLLIElement | null = null;
  let activeCard: HTMLElement | null = null;
  let activeScroll: HTMLElement | null = null;
  let activeList: HTMLElement | null = null;
  let savedGeometry: SavedGeometry | null = null;
  let morphFrame = 0;
  let viewportFrame = 0;
  let stickToBottom = true;
  let lastTap: { time: number; x: number; y: number } | null = null;
  let gesture: TapGesture | null = null;
  let sending = false;
  let deleting = false;
  let lastFailedSend: { peerDid: string; text: string; submissionId: string } | null = null;

  const shell = root.closest<HTMLElement>('.messages-screen') ?? root.parentElement;
  const dock = shell?.querySelector<HTMLElement>('.messages-dock') ?? null;

  function cardFor(peerDid: string): HTMLElement | null {
    const item = items.find((el) => el.dataset.peerDid === peerDid);
    return item?.querySelector<HTMLElement>('.friend-card') ?? null;
  }

  function dispatchState(detail: { state: 'list' | 'expanded'; peerDid?: string; source?: string }): void {
    root.dispatchEvent(
      new CustomEvent('messages-hub:state-change', { detail, bubbles: true }),
    );
  }

  function dispatchSendState(
    status: SendState,
    detail: { peerDid: string; text: string; message?: string },
  ): void {
    root.dispatchEvent(
      new CustomEvent('messages-hub:send-state', {
        detail: { status, ...detail },
        bubbles: true,
      }),
    );
  }

  function alertFor(card: HTMLElement | null): HTMLElement | null {
    return card?.querySelector<HTMLElement>('[data-chat-alert]') ?? null;
  }

  function clearAlert(): void {
    const alert = alertFor(activeCard);
    if (!alert) return;
    alert.textContent = '';
    alert.hidden = true;
  }

  function showAlert(message: string): void {
    const alert = alertFor(activeCard);
    if (!alert) return;
    alert.textContent = message;
    alert.hidden = false;
  }

  function updateCardSummary(conv: HubConversationData): void {
    const card = cardFor(conv.peerDid);
    if (!card) return;
    const last = conv.messages[conv.messages.length - 1];
    const preview = card.querySelector<HTMLElement>('.friend-preview');
    const time = card.querySelector<HTMLTimeElement>('.friend-time');
    if (preview) preview.textContent = last ? last.text : 'no messages yet';
    if (time) {
      if (last) {
        time.dateTime = last.createdAt;
        time.textContent = last.relativeTime || 'now';
      } else {
        time.removeAttribute('datetime');
        time.textContent = '';
      }
    }
  }

  function cancelMorph(): void {
    if (morphFrame) {
      cancelAnimationFrame(morphFrame);
      morphFrame = 0;
    }
  }

  function clearMorphInlineStyles(
    card: HTMLElement,
    chatSurface: HTMLElement | null,
  ): void {
    card.style.removeProperty('border-radius');
    if (chatSurface) {
      chatSurface.style.removeProperty('opacity');
      chatSurface.style.removeProperty('transform');
    }
    const preview = card.querySelector<HTMLElement>('.friend-preview');
    const chevron = card.querySelector<HTMLElement>('.friend-chevron');
    for (const node of [preview, chevron]) {
      if (!node) continue;
      node.style.removeProperty('opacity');
      node.style.removeProperty('visibility');
    }
    items.forEach((entry) => {
      entry.style.removeProperty('opacity');
      entry.style.removeProperty('pointer-events');
    });
  }

  // Expanded height follows the floating dock's current top edge so the card
  // keeps its 8px gap when the software keyboard (or a window resize) moves
  // the dock up/down. The chat stays pinned to the newest message if it was
  // at the bottom before the resize, and preserves the reading position if not.
  function measureExpandedHeight(precomputedPadTop?: number): number {
    const rootRect = root.getBoundingClientRect();
    const padTop =
      precomputedPadTop ?? (Number.parseFloat(getComputedStyle(rail!).paddingTop) || 0);
    const desiredTop = rootRect.top + padTop;
    const dockTop = dock?.getBoundingClientRect().top ?? rootRect.bottom - 110;
    const dockGap = cssNumber(root, '--messages-dock-gap', EXPANDED_DOCK_GAP);
    return Math.max(180, Math.round(dockTop - dockGap - desiredTop));
  }

  function applyListSearch(resetScroll = false): void {
    if (!searchInput) return;
    const query = searchInput.value;
    const active = normalizeSearchText(query).length > 0;
    let count = 0;
    for (const item of items) {
      const matches = matchesRecipientQuery(
        item.dataset.hubSearch ?? item.dataset.peerDid ?? '',
        query,
      );
      item.hidden = !matches;
      if (matches) count += 1;
    }
    if (searchClear) {
      const open = searchForm?.dataset.open === 'true';
      searchClear.hidden = !open;
      searchClear.setAttribute('aria-label', query.length === 0 ? 'Close search' : 'Clear search');
    }
    if (searchEmpty) searchEmpty.hidden = !active || count > 0;
    root.dataset.listFilter = active ? 'active' : 'idle';
    if (searchStatus) {
      if (!active) {
        searchStatus.textContent = `${count} ${count === 1 ? 'conversation' : 'conversations'}`;
      } else {
        searchStatus.textContent =
          count === 0
            ? 'no matching conversations'
            : `${count} matching ${count === 1 ? 'conversation' : 'conversations'}`;
      }
    }
    if (resetScroll) rail!.scrollTop = 0;
  }

  function setSearchOpen(open: boolean, focusInput = true): void {
    if (!searchForm || !searchInput || !searchTrigger) return;
    const currentlyOpen = searchForm.dataset.open === 'true';
    if (open) {
      if (!currentlyOpen) {
        searchForm.dataset.open = 'true';
        searchTrigger.setAttribute('aria-expanded', 'true');
        searchInput.tabIndex = 0;
        applyListSearch();
      }
      if (focusInput) searchInput.focus({ preventScroll: true });
      return;
    }
    if (!currentlyOpen) return;
    searchForm.dataset.open = 'false';
    searchTrigger.setAttribute('aria-expanded', 'false');
    searchInput.tabIndex = -1;
    searchInput.value = '';
    searchInput.blur();
    applyListSearch();
  }

  function resetListSearch(): void {
    if (searchForm) searchForm.dataset.open = 'false';
    if (searchTrigger) searchTrigger.setAttribute('aria-expanded', 'false');
    if (searchInput) {
      searchInput.value = '';
      searchInput.tabIndex = -1;
      searchInput.blur();
    }
    applyListSearch();
  }

  function syncExpandedHeight(): void {
    if (state !== 'expanded' || !activeItem) return;
    root.style.setProperty('--messages-expanded-h', `${measureExpandedHeight()}px`);
    if (morphFrame) return;
    if (stickToBottom && activeScroll) {
      requestAnimationFrame(() => {
        if (state === 'expanded' && stickToBottom && activeScroll) {
          activeScroll.scrollTop = activeScroll.scrollHeight;
        }
      });
    }
  }

  function scheduleExpandedSync(): void {
    if (viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0;
      syncExpandedHeight();
    });
  }

  function renderMessages(
    conv: HubConversationData,
    options: { stick?: boolean } = {},
  ): void {
    if (!activeList || !activeScroll) return;
    const previousTop = activeScroll.scrollTop;
    regroupConversation(conv);
    activeList.innerHTML = '';
    if (conv.messages.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'chat-msg__empty';
      empty.textContent = 'no messages yet — say something nice.';
      activeList.appendChild(empty);
    } else {
      for (const message of conv.messages) {
        activeList.appendChild(
          renderMessageItem(message, conv.peerDid, viewerInfo.did, { live }),
        );
      }
    }
    if (options.stick === false) {
      activeScroll.scrollTop = previousTop;
      return;
    }
    stickToBottom = true;
    activeScroll.scrollTop = activeScroll.scrollHeight;
  }

  function expand(
    peerDid: string,
    item: HTMLLIElement,
    card: HTMLElement,
    options: { focusComposer?: boolean; source?: string } = {},
  ): void {
    const conv = byDid.get(peerDid);
    if (!conv) return;
    cancelMorph();
    activeItem = item;
    activeCard = card;
    clearAlert();

    const cardRect = card.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const railStyle = getComputedStyle(rail!);
    const padTop = Number.parseFloat(railStyle.paddingTop) || 0;
    const startScroll = rail!.scrollTop;
    const startWidth = itemRect.width;
    const startHeight = cardRect.height;
    const startRadius = Number.parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
    const activeRadius =
      Number.parseFloat(
        getComputedStyle(root).getPropertyValue('--messages-card-active-radius'),
      ) || startRadius;
    const microRect = micro?.getBoundingClientRect();
    const microStyle = micro ? getComputedStyle(micro) : null;
    const startMicroHeight = microRect?.height ?? 0;
    const startMicroMarginTop = microStyle ? Number.parseFloat(microStyle.marginTop) || 0 : 0;
    const startMicroPadBottom = microStyle ? Number.parseFloat(microStyle.paddingBottom) || 0 : 0;

    activeScroll = card.querySelector<HTMLElement>('[data-chat-scroll]');
    activeList = card.querySelector<HTMLElement>('[data-chat-list]');
    const chatSurface = card.querySelector<HTMLElement>('[data-chat-surface]');
    if (!activeScroll || !activeList || !chatSurface) return;
    const preview = card.querySelector<HTMLElement>('.friend-preview');
    const chevron = card.querySelector<HTMLElement>('.friend-chevron');
    const siblingItems = items.filter((entry) => entry !== item && !entry.hidden);

    // Stop the expanded card 8px above the floating dock; lift the track so the
    // selected card top lands at the rail top padding.
    const targetWidth = Math.min(600, root.clientWidth - 20);
    const targetHeight = measureExpandedHeight(padTop);
    const targetTranslate = startScroll - item.offsetTop;

    savedGeometry = {
      width: startWidth,
      height: startHeight,
      radius: startRadius,
      microHeight: startMicroHeight,
      microMarginTop: startMicroMarginTop,
      microPadBottom: startMicroPadBottom,
    };
    root.style.setProperty('--messages-expanded-h', `${targetHeight}px`);

    renderMessages(conv);
    chatSurface.removeAttribute('inert');
    chatSurface.setAttribute('aria-hidden', 'false');

    // Apply starting geometry inline before flipping the state attributes so
    // the first painted frame is still the compact card.
    root.classList.add('is-morphing');
    item.style.width = `${startWidth}px`;
    card.style.height = `${startHeight}px`;
    card.style.borderRadius = `${startRadius}px`;
    track!.style.transform = 'translate3d(0, 0, 0)';
    if (micro) {
      micro.style.height = `${startMicroHeight}px`;
      micro.style.marginTop = `${startMicroMarginTop}px`;
      micro.style.paddingBottom = `${startMicroPadBottom}px`;
      micro.style.opacity = '1';
    }
    chatSurface.style.opacity = '0';
    chatSurface.style.transform = 'translate3d(0, 10px, 0)';
    if (preview) {
      preview.style.visibility = 'visible';
      preview.style.opacity = '1';
    }
    if (chevron) {
      chevron.style.visibility = 'visible';
      chevron.style.opacity = '1';
    }
    siblingItems.forEach((entry) => {
      entry.style.opacity = '1';
    });

    state = 'expanded';
    selectedDid = peerDid;
    root.dataset.state = 'expanded';
    root.dataset.selectedPeer = peerDid;
    root.classList.remove('is-collapsing');
    dispatchState({ state: 'expanded', peerDid, source: options.source });
    items.forEach((entry) => {
      if (entry === item) {
        entry.dataset.active = 'true';
        entry.inert = false;
      } else {
        entry.inert = true;
      }
    });

    const duration = prefersReducedMotion()
      ? 0
      : cssNumber(root, '--messages-morph-dur', MORPH_DURATION_MS);
    const finish = (): void => {
      morphFrame = 0;
      root.classList.remove('is-morphing');
      item.style.width = '';
      card.style.height = '';
      if (micro) {
        micro.style.height = '';
        micro.style.marginTop = '';
        micro.style.paddingBottom = '';
        micro.style.opacity = '';
      }
      clearMorphInlineStyles(card, chatSurface);
      track!.style.transform = `translate3d(0, ${targetTranslate}px, 0)`;
      stickToBottom = true;
      syncExpandedHeight();
      if (activeScroll) activeScroll.scrollTop = activeScroll.scrollHeight;
      if (options.focusComposer) {
        root.dispatchEvent(
          new CustomEvent('messages-hub:focus-composer', {
            detail: { peerDid },
            bubbles: true,
          }),
        );
      }
    };

    if (duration <= 0) {
      finish();
      return;
    }

    const startTime = performance.now();
    const step = (now: number): void => {
      // A rAF timestamp can precede the click's performance.now() by a few
      // milliseconds; clamp so the eased progress never goes negative.
      const t = clamp01((now - startTime) / duration);
      const p = bubbleEase(t);
      const width = lerp(startWidth, targetWidth, p);
      const height = lerp(startHeight, targetHeight, p);
      item.style.width = `${width}px`;
      card.style.height = `${height}px`;
      card.style.borderRadius = `${lerp(startRadius, activeRadius, p)}px`;
      track!.style.transform = `translate3d(0, ${lerp(0, targetTranslate, p)}px, 0)`;
      if (micro) {
        micro.style.height = `${startMicroHeight * (1 - p)}px`;
        micro.style.marginTop = `${startMicroMarginTop * (1 - p)}px`;
        micro.style.paddingBottom = `${startMicroPadBottom * (1 - p)}px`;
        micro.style.opacity = `${1 - p}`;
      }
      const siblingOpacity = 1 - smoothStep(p);
      siblingItems.forEach((entry) => {
        entry.style.opacity = `${siblingOpacity}`;
      });
      const chromeOpacity = 1 - smoothStep(clamp01(p / 0.45));
      if (preview) preview.style.opacity = `${chromeOpacity}`;
      if (chevron) chevron.style.opacity = `${chromeOpacity}`;
      const reveal = smoothStep(clamp01(p / 0.55));
      chatSurface.style.opacity = `${reveal}`;
      chatSurface.style.transform = `translate3d(0, ${(lerp(10, 0, reveal)).toFixed(2)}px, 0)`;
      if (activeScroll && stickToBottom) {
        activeScroll.scrollTop = activeScroll.scrollHeight;
      }
      if (t < 1) {
        morphFrame = requestAnimationFrame(step);
      } else {
        finish();
      }
    };
    morphFrame = requestAnimationFrame(step);
  }

  function collapse(): void {
    if (state !== 'expanded' || !activeItem || !activeCard || !savedGeometry) return;
    cancelMorph();
    const collapsedPeer = selectedDid;
    const item = activeItem;
    const card = activeCard;
    const saved = savedGeometry;
    const chatSurface = card.querySelector<HTMLElement>('[data-chat-surface]');

    const cardRect = card.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const startWidth = itemRect.width;
    const startHeight = cardRect.height;
    const trackTransform =
      getComputedStyle(track!).transform === 'none'
        ? 'matrix(1, 0, 0, 1, 0, 0)'
        : getComputedStyle(track!).transform;
    const startTranslate = new DOMMatrixReadOnly(trackTransform).m42 || 0;
    const microRect = micro?.getBoundingClientRect();
    const microStyle = micro ? getComputedStyle(micro) : null;
    const startMicroHeight = microRect?.height ?? 0;
    const startMicroMarginTop = microStyle ? Number.parseFloat(microStyle.marginTop) || 0 : 0;
    const startMicroPadBottom = microStyle ? Number.parseFloat(microStyle.paddingBottom) || 0 : 0;
    const startChatOpacity =
      chatSurface && chatSurface.style.opacity !== ''
        ? Number.parseFloat(chatSurface.style.opacity) || 0
        : 1;
    const chatTransform = chatSurface ? getComputedStyle(chatSurface).transform : 'none';
    const startChatShift =
      chatTransform && chatTransform !== 'none'
        ? new DOMMatrixReadOnly(chatTransform).m42 || 0
        : 0;
    const startRadius =
      Number.parseFloat(getComputedStyle(card).borderTopLeftRadius) || saved.radius;
    const preview = card.querySelector<HTMLElement>('.friend-preview');
    const chevron = card.querySelector<HTMLElement>('.friend-chevron');
    const startPreviewOpacity = preview?.style.opacity
      ? Number.parseFloat(preview.style.opacity) || 0
      : 0;
    const startChevronOpacity = chevron?.style.opacity
      ? Number.parseFloat(chevron.style.opacity) || 0
      : 0;
    const siblingItems = items.filter((entry) => entry !== item && !entry.hidden);
    const siblingStartOpacity = new Map<HTMLLIElement, number>();
    siblingItems.forEach((entry) => {
      const parsed = Number.parseFloat(entry.style.opacity);
      siblingStartOpacity.set(entry, Number.isFinite(parsed) ? parsed : 0);
    });

    state = 'list';
    selectedDid = '';
    root.dataset.state = 'list';
    delete root.dataset.selectedPeer;
    root.classList.add('is-collapsing', 'is-morphing');
    items.forEach((entry) => {
      entry.inert = false;
    });

    item.style.width = `${startWidth}px`;
    card.style.height = `${startHeight}px`;
    card.style.borderRadius = `${startRadius}px`;
    track!.style.transform = `translate3d(0, ${startTranslate}px, 0)`;
    if (micro) {
      micro.style.height = `${startMicroHeight}px`;
      micro.style.marginTop = `${startMicroMarginTop}px`;
      micro.style.paddingBottom = `${startMicroPadBottom}px`;
      micro.style.opacity = '0';
    }
    if (chatSurface) {
      chatSurface.style.opacity = `${startChatOpacity}`;
      chatSurface.style.transform = `translate3d(0, ${startChatShift}px, 0)`;
    }
    if (preview) {
      preview.style.visibility = 'visible';
      preview.style.opacity = `${startPreviewOpacity}`;
    }
    if (chevron) {
      chevron.style.visibility = 'visible';
      chevron.style.opacity = `${startChevronOpacity}`;
    }
    siblingItems.forEach((entry) => {
      entry.style.opacity = `${siblingStartOpacity.get(entry) ?? 0}`;
    });

    const finish = (): void => {
      morphFrame = 0;
      root.classList.remove('is-morphing', 'is-collapsing');
      delete item.dataset.active;
      item.style.width = '';
      card.style.height = '';
      track!.style.transform = '';
      if (micro) {
        micro.style.height = '';
        micro.style.marginTop = '';
        micro.style.paddingBottom = '';
        micro.style.opacity = '';
      }
      clearMorphInlineStyles(card, chatSurface);
      if (chatSurface) {
        chatSurface.setAttribute('inert', '');
        chatSurface.setAttribute('aria-hidden', 'true');
      }
      clearAlert();
      activeItem = null;
      activeCard = null;
      activeScroll = null;
      activeList = null;
      savedGeometry = null;
      stickToBottom = true;
      if (state === 'list') {
        dispatchState({ state: 'list', peerDid: collapsedPeer });
        item.querySelector<HTMLElement>('[data-card-open]')?.focus({ preventScroll: true });
      }
    };

    const duration = prefersReducedMotion()
      ? 0
      : cssNumber(root, '--messages-morph-dur', MORPH_DURATION_MS);
    if (duration <= 0) {
      finish();
      return;
    }

    const startTime = performance.now();
    const step = (now: number): void => {
      const t = clamp01((now - startTime) / duration);
      const p = bubbleEase(t);
      item.style.width = `${lerp(startWidth, saved.width, p)}px`;
      card.style.height = `${lerp(startHeight, saved.height, p)}px`;
      card.style.borderRadius = `${lerp(startRadius, saved.radius, p)}px`;
      track!.style.transform = `translate3d(0, ${lerp(startTranslate, 0, p)}px, 0)`;
      if (micro) {
        micro.style.height = `${lerp(startMicroHeight, saved.microHeight, p)}px`;
        micro.style.marginTop = `${lerp(startMicroMarginTop, saved.microMarginTop, p)}px`;
        micro.style.paddingBottom = `${lerp(startMicroPadBottom, saved.microPadBottom, p)}px`;
        micro.style.opacity = `${p}`;
      }
      const siblingReveal = smoothStep(clamp01((p - 0.25) / 0.6));
      siblingItems.forEach((entry) => {
        entry.style.opacity = `${lerp(
          siblingStartOpacity.get(entry) ?? 0,
          1,
          siblingReveal,
        )}`;
      });
      const chromeReveal = smoothStep(clamp01((p - 0.15) / 0.55));
      if (preview) {
        preview.style.opacity = `${lerp(startPreviewOpacity, 1, chromeReveal)}`;
      }
      if (chevron) {
        chevron.style.opacity = `${lerp(startChevronOpacity, 1, chromeReveal)}`;
      }
      if (chatSurface) {
        const chatOpacity = 1 - smoothStep(clamp01(p / 0.72));
        chatSurface.style.opacity = `${startChatOpacity * chatOpacity}`;
        chatSurface.style.transform = `translate3d(0, ${lerp(startChatShift, 8, p).toFixed(2)}px, 0)`;
      }
      if (t < 1) {
        morphFrame = requestAnimationFrame(step);
      } else {
        finish();
      }
    };
    morphFrame = requestAnimationFrame(step);
  }

  // Click on the collapsed card overlay expands it in place; the bottom-right
  // `<` button collapses the expanded card.
  root.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const collapseButton = target?.closest<HTMLButtonElement>('[data-chat-collapse]');
      if (collapseButton) {
        if (state === 'expanded') {
          event.preventDefault();
          collapse();
        }
        return;
      }
      const deleteButton = target?.closest<HTMLButtonElement>('[data-chat-delete]');
      if (deleteButton) {
        if (state === 'expanded' && live) {
          event.preventDefault();
          event.stopPropagation();
          void deleteExpandedMessage(deleteButton.dataset.rkey ?? '');
        }
        return;
      }
      if (state === 'expanded') return;
      const link = target?.closest<HTMLAnchorElement>('.friend-card__open');
      if (!link) return;
      if (
        event instanceof MouseEvent &&
        (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      ) {
        return;
      }
      const card = link.closest<HTMLElement>('.friend-card');
      const item = link.closest<HTMLLIElement>('.friend-item');
      const peerDid = card?.dataset.peerDid ?? item?.dataset.peerDid ?? '';
      if (!card || !item || !byDid.has(peerDid)) return;
      event.preventDefault();
      expand(peerDid, item, card, { source: 'card' });
    },
    { signal },
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || state !== 'expanded') return;
      event.preventDefault();
      collapse();
    },
    { signal },
  );

  // A single click/tap off the expanded card collapses it. Leave the floating
  // dock/composer and top bar alone so writing or navigating keeps working.
  document.addEventListener(
    'click',
    (event) => {
      if (state !== 'expanded' || !activeCard) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || activeCard.contains(target)) return;
      if (target.closest('.messages-dock, .app-topbar, [data-dock-popover]')) return;
      collapse();
    },
    { signal },
  );

  // Gestures on the expanded card: double click/tap or a right back-swipe
  // collapses it. Interactive controls and inputs keep their native behavior.
  root.addEventListener(
    'pointerdown',
    (event) => {
      if (state !== 'expanded' || !activeCard) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !activeCard.contains(target)) return;
      if (target.closest('button, a, input, textarea, select')) return;
      gesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastTime: performance.now(),
        axis: 'pending',
        moved: false,
        velocityX: 0,
      };
    },
    { signal },
  );

  root.addEventListener(
    'pointermove',
    (event) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      const now = performance.now();
      const dt = now - gesture.lastTime;
      if (dt > 0) gesture.velocityX = (event.clientX - gesture.lastX) / dt;
      gesture.lastX = event.clientX;
      gesture.lastTime = now;
      if (gesture.axis === 'pending') {
        if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return;
        gesture.moved = true;
        gesture.axis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
        if (gesture.axis === 'horizontal' && activeCard) {
          try {
            root.setPointerCapture(gesture.pointerId);
          } catch {
            // Synthetic events may not support capture.
          }
        }
      }
      if (gesture.axis === 'horizontal' && activeCard) {
        const pull = dx > 0 ? Math.min(48, dx * 0.35) : Math.max(-18, dx * 0.12);
        activeCard.classList.add('is-swiping');
        activeCard.style.transform = `translate3d(${pull}px, 0, 0)`;
      }
    },
    { signal },
  );

  function finishGesture(event: PointerEvent, cancelled: boolean): void {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const finished = gesture;
    gesture = null;
    const dx = event.clientX - finished.startX;
    if (activeCard) {
      activeCard.classList.remove('is-swiping');
      activeCard.style.transform = '';
    }
    if (cancelled) {
      lastTap = null;
      return;
    }
    if (!finished.moved) {
      const now = performance.now();
      const isDoubleTap =
        lastTap !== null &&
        now - lastTap.time <= 340 &&
        Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 36;
      if (isDoubleTap) {
        lastTap = null;
        collapse();
      } else {
        lastTap = { time: now, x: event.clientX, y: event.clientY };
      }
      return;
    }
    lastTap = null;
    if (finished.axis === 'horizontal') {
      const projected = dx + finished.velocityX * 120;
      if (projected >= SWIPE_COLLAPSE_PX) collapse();
    }
  }

  root.addEventListener('pointerup', (event) => finishGesture(event, false), { signal });
  root.addEventListener('pointercancel', (event) => finishGesture(event, true), { signal });

  // Track whether the chat scroller is pinned to the newest message; keyboard
  // and viewport resizes shrink/grow the panel while keeping that anchor.
  for (const scroller of root.querySelectorAll<HTMLElement>('[data-chat-scroll]')) {
    scroller.addEventListener(
      'scroll',
      () => {
        if (scroller !== activeScroll) return;
        stickToBottom =
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 28;
      },
      { passive: true, signal },
    );
  }

  // Main list search: a collapsed icon trigger expands into the filter pill.
  // Enter opens the first visible result; Escape clears then collapses.
  if (searchForm && searchInput && searchTrigger) {
    searchTrigger.addEventListener(
      'click',
      () => setSearchOpen(searchForm.dataset.open !== 'true'),
      { signal },
    );
    searchInput.addEventListener('input', () => applyListSearch(true), { signal });
    searchInput.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          if (searchForm.dataset.open !== 'true') return;
          event.preventDefault();
          event.stopPropagation();
          if (searchInput.value !== '') {
            searchInput.value = '';
            applyListSearch(true);
          } else {
            setSearchOpen(false, false);
          }
          return;
        }
        if (event.key === 'ArrowDown') {
          const first = items.find((item) => !item.hidden);
          const link = first?.querySelector<HTMLElement>('[data-card-open]');
          if (link) {
            event.preventDefault();
            link.focus({ preventScroll: false });
          }
        }
      },
      { signal },
    );
    searchForm.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        if (searchInput.value.trim() === '') return;
        const first = items.find((item) => !item.hidden);
        first?.querySelector<HTMLElement>('[data-card-open]')?.click();
      },
      { signal },
    );
    searchClear?.addEventListener(
      'click',
      () => {
        if (searchInput.value === '') {
          setSearchOpen(false, false);
          return;
        }
        searchInput.value = '';
        applyListSearch(true);
        searchInput.focus({ preventScroll: true });
      },
      { signal },
    );
    searchForm.addEventListener(
      'focusout',
      () => {
        requestAnimationFrame(() => {
          if (searchForm.dataset.open !== 'true') return;
          if (searchForm.contains(document.activeElement)) return;
          if (searchInput.value === '') setSearchOpen(false, false);
        });
      },
      { signal },
    );
    applyListSearch();
  }

  // Searchable dock compose rows open the matching conversation in place
  // instead of navigating away from the prototype list.
  shell?.addEventListener(
    'click',
    (event) => {
      if (state !== 'list') return;
      const target = event.target instanceof Element ? event.target : null;
      const row = target?.closest<HTMLAnchorElement>(
        '.dock-recipients[data-recipient-searchable="true"] a[data-recipient-did]',
      );
      if (!row) return;
      const peerDid = row.dataset.recipientDid ?? '';
      const item = items.find((el) => el.dataset.peerDid === peerDid);
      const card = item?.querySelector<HTMLElement>('.friend-card');
      if (!item || !card) return;
      event.preventDefault();
      const popover = row.closest<HTMLElement & { hidePopover?: () => void }>('[popover]');
      if (popover?.matches(':popover-open')) popover.hidePopover?.();
      resetListSearch();
      expand(peerDid, item, card, { source: 'dock', focusComposer: true });
    },
    { signal },
  );

  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(scheduleExpandedSync);
    if (dock) resizeObserver.observe(dock);
    if (shell) resizeObserver.observe(shell);
    resizeObserver.observe(root);
    signal.addEventListener('abort', () => resizeObserver.disconnect());
  }
  signal.addEventListener('abort', () => {
    cancelMorph();
    if (viewportFrame) {
      cancelAnimationFrame(viewportFrame);
      viewportFrame = 0;
    }
  });
  window.addEventListener('resize', scheduleExpandedSync, { passive: true, signal });
  window.visualViewport?.addEventListener('resize', scheduleExpandedSync, { passive: true, signal });
  window.visualViewport?.addEventListener('scroll', scheduleExpandedSync, { passive: true, signal });

  async function sendExpandedMessage(text: string): Promise<void> {
    if (!live) {
      const conv = byDid.get(selectedDid);
      if (!conv) return;
      const createdAt = new Date().toISOString();
      conv.messages = [
        ...conv.messages,
        {
          id: `local-${Date.now()}`,
          text,
          own: true,
          groupStart: false,
          name: viewerInfo.name,
          ...(viewerInfo.handle ? { handle: viewerInfo.handle } : {}),
          initial: viewerInfo.initial,
          tone: viewerInfo.tone,
          hasAvatar: viewerInfo.hasAvatar,
          relativeTime: 'now',
          absoluteTime: absoluteTime(createdAt),
          createdAt,
        },
      ];
      renderMessages(conv);
      updateCardSummary(conv);
      return;
    }
    if (sending) return;
    const peerDid = selectedDid;
    const conv = byDid.get(peerDid);
    if (!conv) return;
    const submissionId =
      lastFailedSend &&
      lastFailedSend.peerDid === peerDid &&
      lastFailedSend.text === text
        ? lastFailedSend.submissionId
        : newSubmissionId();
    sending = true;
    clearAlert();
    const createdAt = new Date().toISOString();
    const pending: HubMessageData = {
      id: submissionId,
      text,
      own: true,
      groupStart: false,
      name: viewerInfo.name,
      ...(viewerInfo.handle ? { handle: viewerInfo.handle } : {}),
      initial: viewerInfo.initial,
      tone: viewerInfo.tone,
      hasAvatar: viewerInfo.hasAvatar,
      relativeTime: 'now',
      absoluteTime: absoluteTime(createdAt),
      createdAt,
      pending: true,
    };
    conv.messages = [...conv.messages, pending];
    renderMessages(conv);
    updateCardSummary(conv);
    dispatchSendState('pending', { peerDid, text });

    const body = new FormData();
    body.set('intent', 'send');
    body.set('text', text);
    body.set('submissionId', submissionId);
    try {
      await submitMutation({
        action: conv.action ?? `/messages/${peerDid}`,
        body,
        signal,
        timeoutMs: MESSAGE_MUTATION_TIMEOUT_MS,
        fallbackError: SEND_FAILED_COPY,
        validate: isSendResult,
        success(payload) {
          const item = payload.item;
          const canonical: HubMessageData = {
            ...pending,
            id: item.rkey,
            text: item.text,
            createdAt: item.createdAt,
            relativeTime: relativeTime(item.createdAt),
            absoluteTime: absoluteTime(item.createdAt),
            pending: false,
          };
          conv.messages = conv.messages.map((message) =>
            message.pending && message.id === submissionId ? canonical : message,
          );
          lastFailedSend = null;
          sending = false;
          if (state === 'expanded' && selectedDid === peerDid) {
            renderMessages(conv);
            clearAlert();
          } else {
            regroupConversation(conv);
          }
          updateCardSummary(conv);
          dispatchSendState('sent', { peerDid, text });
        },
        rollback(error) {
          conv.messages = conv.messages.filter(
            (message) => !(message.pending && message.id === submissionId),
          );
          lastFailedSend = { peerDid, text, submissionId };
          sending = false;
          if (state === 'expanded' && selectedDid === peerDid) {
            renderMessages(conv, { stick: stickToBottom });
            showAlert(error.message);
          } else {
            regroupConversation(conv);
          }
          updateCardSummary(conv);
          dispatchSendState('failed', {
            peerDid,
            text,
            message: error.message,
          });
        },
      });
    } catch {
      // rollback above owns the fixed user-facing failure path
    }
  }

  async function deleteExpandedMessage(rkey: string): Promise<void> {
    if (!live || deleting || !selectedDid || !rkey) return;
    const peerDid = selectedDid;
    const conv = byDid.get(peerDid);
    if (!conv) return;
    const index = conv.messages.findIndex(
      (message) => message.id === rkey && message.own && !message.pending,
    );
    if (index < 0) return;
    deleting = true;
    clearAlert();
    const previous = conv.messages;
    conv.messages = conv.messages.filter((_, entryIndex) => entryIndex !== index);
    renderMessages(conv, { stick: stickToBottom });
    updateCardSummary(conv);
    const body = new FormData();
    body.set('intent', 'delete');
    body.set('rkey', rkey);
    try {
      await submitMutation({
        action: conv.action ?? `/messages/${peerDid}`,
        body,
        signal,
        timeoutMs: MESSAGE_MUTATION_TIMEOUT_MS,
        fallbackError: DELETE_FAILED_COPY,
        validate: isDeleteResult,
        validStatuses: [200],
        success() {
          deleting = false;
          if (state === 'expanded' && selectedDid === peerDid) clearAlert();
        },
        rollback(error) {
          deleting = false;
          conv.messages = previous;
          if (state === 'expanded' && selectedDid === peerDid) {
            renderMessages(conv, { stick: stickToBottom });
            showAlert(error.message);
          } else {
            regroupConversation(conv);
          }
          updateCardSummary(conv);
        },
      });
    } catch {
      // rollback above owns the fixed user-facing failure path
    }
  }

  root.addEventListener(
    'messages-hub:send',
    (event) => {
      if (state !== 'expanded' || !selectedDid) return;
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      const text = typeof detail?.text === 'string' ? detail.text.trim() : '';
      if (!text) return;
      void sendExpandedMessage(text);
    },
    { signal },
  );

  // Initial state
  root.dataset.state = 'list';
  if (items.length > 0) root.dataset.listFilter = 'idle';
  items.forEach((entry) => {
    const surface = entry.querySelector<HTMLElement>('[data-chat-surface]');
    surface?.setAttribute('inert', '');
    surface?.setAttribute('aria-hidden', 'true');
  });
}

export function initMessagesHubs(root: ParentNode = document): void {
  const runtime = hubRuntime();
  for (const [el, controller] of runtime.roots) {
    if (!el.isConnected) {
      controller.abort();
      runtime.roots.delete(el);
    }
  }
  for (const hub of root.querySelectorAll<HTMLElement>('.messages-hub')) {
    setupHub(hub);
  }
}

registerPageRuntime('messages-hub', (doc) => {
  doc.addEventListener('astro:page-load', () => initMessagesHubs(doc));
});
