// Pure /messages inbox and /messages/[peer] thread view models + POST form
// boundary validation (D37, D39). No Date.now() and no OAuth/PDS imports:
// callers pass an explicit `now` and the already-loaded peer profiles/thread
// reads, so unit tests and the pages agree on the same state and every state
// is a compile-checked union. Message rows group like the D18 story chat.
import type {
  DirectMessageItem,
  DirectThreadItem,
  ListError,
  PublicProfile,
} from '../space-view';
import {
  avatarTint,
  handleLabel,
  profileInitial,
  profileName,
  profileSecondaryHandle,
  shortDid,
  shortDidTail,
} from '../profile-display';
import {
  chatRelativeTime,
  STORY_CHAT_GROUP_WINDOW_MS,
  storyChatCount,
} from '../story-chat';
import {
  avatarToneFor,
  storyInitial,
  type StoryAvatarTone,
  type TimeInput,
} from '../story-cards';
import { encodeMessagePayload, PAYLOAD_LIMITS } from '../payload';
import { ERROR_COPY } from '../user-errors';
import { isSubmissionId } from '../story-submission';

export const MESSAGES_NOT_MUTUAL_COPY = 'that person is no longer in your circle.';

// D39 route choice: the thread lives at `/messages/<peer-did>` (the raw DID is
// a valid single path segment, like `/avatar/<did>`).
export function messageThreadHref(peerDid: string): string {
  return `/messages/${peerDid}`;
}

// D43: recipient popover rows land in the thread with the composer focused.
export function messageComposeHref(peerDid: string): string {
  return `${messageThreadHref(peerDid)}?compose=1`;
}

const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;

export function isDirectPeerDid(value: string): boolean {
  return typeof value === 'string' && value.length <= 512 && DID_PATTERN.test(value);
}

function timeMs(stamp: string): number {
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

// Inbox order: newest last message first, then descending URI for a stable
// tie-break; invalid timestamps sort after valid ones.
function compareInboxEntriesDesc(
  a: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
  b: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
): number {
  const ta = timeMs(a.createdAt);
  const tb = timeMs(b.createdAt);
  if (ta !== tb) {
    if (ta === Number.NEGATIVE_INFINITY) return 1;
    if (tb === Number.NEGATIVE_INFINITY) return -1;
    return tb - ta;
  }
  if (a.uri === b.uri) return 0;
  return a.uri < b.uri ? 1 : -1;
}

// Thread rows ascending by (createdAt, uri), matching the D39 merge contract.
function compareMessagesAsc(
  a: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
  b: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
): number {
  const ta = timeMs(a.createdAt);
  const tb = timeMs(b.createdAt);
  if (ta !== tb) {
    if (ta === Number.NEGATIVE_INFINITY) return -1;
    if (tb === Number.NEGATIVE_INFINITY) return 1;
    return ta - tb;
  }
  if (a.uri === b.uri) return 0;
  return a.uri < b.uri ? -1 : 1;
}

export interface MessageThreadRowView {
  peerDid: string;
  name: string;
  meta: string;
  initial: string;
  tint: ReturnType<typeof avatarTint>;
  hasAvatar: boolean;
  preview: string;
  relativeTime: string;
  lastMessageAt: string;
  href: string;
}

export interface MessagesInboxBase {
  // Fixed user-facing alert copy, in render order.
  alerts: string[];
}

export type MessagesInboxView =
  | (MessagesInboxBase & { kind: 'ready'; rows: MessageThreadRowView[]; countLabel: string })
  | (MessagesInboxBase & { kind: 'empty' })
  | (MessagesInboxBase & { kind: 'no-mutuals' })
  | (MessagesInboxBase & { kind: 'error' });

export interface BuildMessagesInboxViewInput {
  now: TimeInput;
  threads?: readonly DirectThreadItem[] | null;
  errors?: readonly ListError[];
  loadError?: string | null;
  hasMutuals?: boolean | null;
  // When supplied (the page reads the friends state), any thread whose peer is
  // not a verified mutual is dropped before rendering, even if a service
  // returned it.
  mutualDids?: readonly string[] | null;
  profiles?: ReadonlyMap<string, PublicProfile | null>;
}

function inboxCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'conversation' : 'conversations'}`;
}

export function buildMessagesInboxView(input: BuildMessagesInboxViewInput): MessagesInboxView {
  if (input.loadError || !input.threads) {
    return {
      kind: 'error',
      alerts: [input.loadError ?? ERROR_COPY.messagesLoadFailed],
    };
  }

  const allowed = input.mutualDids ? new Set(input.mutualDids) : null;
  const entries = input.threads
    .filter((thread) => !allowed || allowed.has(thread.peerDid))
    .map((thread) => {
      const messages = Array.isArray(thread.messages) ? thread.messages : [];
      const lastMessage = thread.lastMessage ?? messages[messages.length - 1];
      if (!lastMessage || messages.length === 0) return null;
      return { thread, lastMessage };
    })
    .filter(
      (entry): entry is { thread: DirectThreadItem; lastMessage: DirectMessageItem } =>
        entry !== null,
    )
    .sort((a, b) => compareInboxEntriesDesc(a.lastMessage, b.lastMessage));

  if (entries.length === 0) {
    if (input.errors && input.errors.length > 0) {
      return { kind: 'error', alerts: [ERROR_COPY.messagesLoadFailed] };
    }
    if (input.hasMutuals === false) return { kind: 'no-mutuals', alerts: [] };
    return { kind: 'empty', alerts: [] };
  }

  const rows: MessageThreadRowView[] = entries.map(({ thread, lastMessage }) => {
    const profile = input.profiles?.get(thread.peerDid) ?? undefined;
    return {
      peerDid: thread.peerDid,
      name: profileName(profile, thread.peerDid, shortDid),
      meta: handleLabel(profile) ?? shortDid(thread.peerDid),
      initial: profileInitial(profile, thread.peerDid),
      tint: avatarTint(thread.peerDid),
      hasAvatar: Boolean(profile?.avatar),
      preview: lastMessage.text,
      relativeTime: chatRelativeTime(lastMessage.createdAt, input.now),
      lastMessageAt: lastMessage.createdAt,
      href: messageThreadHref(thread.peerDid),
    };
  });

  const alerts: string[] = [];
  if (input.errors && input.errors.length > 0) {
    alerts.push(ERROR_COPY.messagesPartialError);
  }
  return { kind: 'ready', rows, countLabel: inboxCountLabel(rows.length), alerts };
}

export interface MessagesPeerView {
  did: string;
  name: string;
  meta: string;
  initial: string;
  tint: ReturnType<typeof avatarTint>;
  hasAvatar: boolean;
}

// D43 recipient popover: one row per verified mutual, threads first (most
// recent activity first), then remaining mutuals by display name. The pure
// model owns ordering and the no-mutuals state; the popover only renders it.
export interface ComposeRecipientRowView {
  peerDid: string;
  name: string;
  meta: string;
  initial: string;
  tint: ReturnType<typeof avatarTint>;
  hasAvatar: boolean;
  href: string;
}

export type ComposeRecipientsView =
  | { kind: 'recipients'; recipients: ComposeRecipientRowView[] }
  | { kind: 'no-mutuals' };

export interface BuildComposeRecipientsViewInput {
  // Verified mutual DIDs from the friends state; null/empty means no circle.
  mutuals?: readonly string[] | null;
  threads?: readonly DirectThreadItem[] | null;
  profiles?: ReadonlyMap<string, PublicProfile | null>;
}

function composeRecipientRow(
  peerDid: string,
  profiles: ReadonlyMap<string, PublicProfile | null> | undefined,
): ComposeRecipientRowView {
  const profile = profiles?.get(peerDid) ?? undefined;
  return {
    peerDid,
    name: profileName(profile, peerDid, shortDid),
    meta: handleLabel(profile) ?? shortDid(peerDid),
    initial: profileInitial(profile, peerDid),
    tint: avatarTint(peerDid),
    hasAvatar: Boolean(profile?.avatar),
    href: messageComposeHref(peerDid),
  };
}

function compareMutualNames(
  a: ComposeRecipientRowView,
  b: ComposeRecipientRowView,
): number {
  const al = a.name.toLowerCase();
  const bl = b.name.toLowerCase();
  if (al !== bl) return al < bl ? -1 : 1;
  if (a.peerDid === b.peerDid) return 0;
  return a.peerDid < b.peerDid ? -1 : 1;
}

export function buildComposeRecipientsView(
  input: BuildComposeRecipientsViewInput,
): ComposeRecipientsView {
  const mutuals = Array.from(new Set(input.mutuals ?? []));
  if (mutuals.length === 0) return { kind: 'no-mutuals' };
  const mutualSet = new Set(mutuals);

  const threadEntries = (input.threads ?? [])
    .filter((thread) => mutualSet.has(thread.peerDid))
    .map((thread) => {
      const messages = Array.isArray(thread.messages) ? thread.messages : [];
      const lastMessage = thread.lastMessage ?? messages[messages.length - 1];
      if (!lastMessage || messages.length === 0) return null;
      return { peerDid: thread.peerDid, lastMessage };
    })
    .filter(
      (entry): entry is { peerDid: string; lastMessage: DirectMessageItem } =>
        entry !== null,
    )
    .sort((a, b) => compareInboxEntriesDesc(a.lastMessage, b.lastMessage));

  const recipients: ComposeRecipientRowView[] = [];
  const seen = new Set<string>();
  for (const entry of threadEntries) {
    if (seen.has(entry.peerDid)) continue;
    seen.add(entry.peerDid);
    recipients.push(composeRecipientRow(entry.peerDid, input.profiles));
  }

  const remaining = mutuals
    .filter((did) => !seen.has(did))
    .map((did) => composeRecipientRow(did, input.profiles))
    .sort(compareMutualNames);
  recipients.push(...remaining);

  return { kind: 'recipients', recipients };
}

export interface DirectMessageRowView {
  repo: string;
  rkey: string;
  uri: string;
  text: string;
  createdAt: string;
  relativeTime: string;
  absoluteTime: string;
  own: boolean;
  name: string;
  handle?: string;
  initial: string;
  tone: StoryAvatarTone;
  hasAvatar: boolean;
  groupStart: boolean;
  continuation: boolean;
  canDelete: boolean;
}

export interface MessagesThreadViewerView {
  did: string;
  name: string;
  handle?: string;
  initial: string;
  tone: StoryAvatarTone;
  hasAvatar: boolean;
}

export interface MessagesThreadBase {
  alerts: string[];
  draftText?: string;
  viewer: MessagesThreadViewerView;
}

export type MessagesThreadView =
  | (MessagesThreadBase & {
      kind: 'thread';
      peer: MessagesPeerView;
      rows: DirectMessageRowView[];
      countLabel: string;
    })
  | (MessagesThreadBase & {
      kind: 'empty';
      peer: MessagesPeerView;
      rows: [];
      countLabel: string;
    })
  | (MessagesThreadBase & {
      kind: 'error';
      peerDid: string;
    });

export interface BuildMessagesThreadViewInput {
  viewerDid: string;
  peerDid: string;
  now: TimeInput;
  viewerProfile?: PublicProfile | null;
  peerProfile?: PublicProfile | null;
  messages?: readonly DirectMessageItem[] | null;
  errors?: readonly ListError[];
  loadError?: string | null;
  notMutual?: boolean;
  // When the page also loaded the friends state, `false` refuses the thread
  // even if messages were produced by the view; `null`/undefined trusts the
  // service's own mutual gate.
  mutual?: boolean | null;
  actionError?: string | null;
  draftText?: string | null;
}

function absoluteTimeLabel(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.valueOf())) return stamp;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date);
}

export function buildPeerView(
  peerDid: string,
  peerProfile?: PublicProfile | null,
): MessagesPeerView {
  const profile = peerProfile ?? undefined;
  return {
    did: peerDid,
    name: profileName(profile, peerDid, shortDid),
    meta: handleLabel(profile) ?? shortDid(peerDid),
    initial: profileInitial(profile, peerDid),
    tint: avatarTint(peerDid),
    hasAvatar: Boolean(profile?.avatar),
  };
}

function threadRowViews(
  messages: readonly DirectMessageItem[],
  input: Pick<BuildMessagesThreadViewInput, 'viewerDid' | 'viewerProfile' | 'peerProfile' | 'now'>,
): DirectMessageRowView[] {
  const sorted = messages.slice().sort(compareMessagesAsc);
  const rows: DirectMessageRowView[] = [];
  let previous: DirectMessageItem | undefined;
  for (const message of sorted) {
    const own = message.repo === input.viewerDid;
    const profile = (own ? input.viewerProfile : input.peerProfile) ?? undefined;
    const name = profileName(profile, message.repo, shortDidTail);
    const currentMs = timeMs(message.createdAt);
    const previousMs = previous ? timeMs(previous.createdAt) : Number.NaN;
    const sameAuthor = previous !== undefined && previous.repo === message.repo;
    const gap = currentMs - previousMs;
    const continuation =
      sameAuthor &&
      Number.isFinite(gap) &&
      gap >= 0 &&
      gap <= STORY_CHAT_GROUP_WINDOW_MS;
    rows.push({
      repo: message.repo,
      rkey: message.rkey,
      uri: message.uri,
      text: message.text,
      createdAt: message.createdAt,
      relativeTime: chatRelativeTime(message.createdAt, input.now),
      absoluteTime: absoluteTimeLabel(message.createdAt),
      own,
      name,
      ...(profileSecondaryHandle(profile) ? { handle: profileSecondaryHandle(profile) } : {}),
      initial: storyInitial(name),
      tone: avatarToneFor(message.repo),
      hasAvatar: Boolean(profile?.avatar),
      groupStart: !continuation,
      continuation,
      canDelete: own,
    });
    previous = message;
  }
  return rows;
}

export function buildMessagesThreadView(input: BuildMessagesThreadViewInput): MessagesThreadView {
  const viewerProfile = input.viewerProfile ?? undefined;
  const viewerName = profileName(viewerProfile, input.viewerDid, shortDidTail);
  const viewerHandle = profileSecondaryHandle(viewerProfile);
  const viewer: MessagesThreadViewerView = {
    did: input.viewerDid,
    name: viewerName,
    ...(viewerHandle ? { handle: viewerHandle } : {}),
    initial: storyInitial(viewerName),
    tone: avatarToneFor(input.viewerDid),
    hasAvatar: Boolean(viewerProfile?.avatar),
  };
  const draftText = typeof input.draftText === 'string' ? input.draftText : undefined;
  const draft = draftText !== undefined ? { draftText } : {};

  if (input.notMutual || input.mutual === false) {
    return {
      kind: 'error',
      peerDid: input.peerDid,
      alerts: [MESSAGES_NOT_MUTUAL_COPY],
      viewer,
      ...draft,
    };
  }

  if (input.loadError || input.messages == null) {
    return {
      kind: 'error',
      peerDid: input.peerDid,
      alerts: [input.loadError ?? ERROR_COPY.messagesLoadFailed],
      viewer,
      ...draft,
    };
  }

  const messages = input.messages;
  const errors = input.errors ?? [];
  const alerts: string[] = [];
  if (input.actionError) alerts.push(input.actionError);
  if (errors.length > 0) alerts.push(ERROR_COPY.threadPartialError);

  if (messages.length === 0 && errors.length > 0) {
    return {
      kind: 'error',
      peerDid: input.peerDid,
      alerts: [ERROR_COPY.messagesLoadFailed],
      viewer,
      ...draft,
    };
  }

  const peer = buildPeerView(input.peerDid, input.peerProfile);
  const rows = threadRowViews(messages, {
    viewerDid: input.viewerDid,
    viewerProfile: input.viewerProfile,
    peerProfile: input.peerProfile,
    now: input.now,
  });
  const countLabel = storyChatCount(rows.length);
  if (rows.length === 0) {
    return { kind: 'empty', peer, rows: [], countLabel, alerts, viewer, ...draft };
  }
  return { kind: 'thread', peer, rows, countLabel, alerts, viewer, ...draft };
}

export const MESSAGES_TEXT_MAX_GRAPHEMES = PAYLOAD_LIMITS.message.text.maxGraphemes;
export const MESSAGE_RKEY_PATTERN = /^[A-Za-z0-9._:~-]{1,256}$/;

export type MessagesThreadPostForm =
  | { ok: true; intent: 'send'; text: string; submissionId?: string }
  | { ok: true; intent: 'delete'; rkey: string; submissionId?: string }
  | { ok: false; intent: 'send'; error: string; text: string; submissionId?: string }
  | { ok: false; intent: 'delete'; error: string; submissionId?: string }
  | { ok: false; intent: 'unknown'; error: string; submissionId?: string };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

// Validate a thread POST once at the request boundary: `send` validates the
// message payload limits (1..1000 graphemes, <= 4000 UTF-8 bytes) and keeps
// the draft text for re-rendering; `delete` accepts a safe rkey only.
export function parseMessagesThreadPostForm(
  form: FormData,
  options: { enhanced?: boolean } = {},
): MessagesThreadPostForm {
  const rawIntent = field(form, 'intent');
  const rawSubmissionId = form.get('submissionId');
  const submissionId = isSubmissionId(rawSubmissionId) ? rawSubmissionId : undefined;
  if (options.enhanced && rawIntent === 'send' && !submissionId) {
    return {
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageActionFailed,
      text: field(form, 'text'),
    };
  }
  if (rawIntent === 'send') {
    const text = field(form, 'text');
    if (text.trim() === '') {
      return { ok: false, intent: 'send', error: ERROR_COPY.messageEmpty, text, submissionId };
    }
    try {
      encodeMessagePayload({ text });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const errorCopy = message.includes('at least 1')
        ? ERROR_COPY.messageEmpty
        : ERROR_COPY.messageTooLong;
      return { ok: false, intent: 'send', error: errorCopy, text, submissionId };
    }
    return { ok: true, intent: 'send', text, submissionId };
  }
  if (rawIntent === 'delete') {
    const rkey = field(form, 'rkey').trim();
    if (!MESSAGE_RKEY_PATTERN.test(rkey)) {
      return { ok: false, intent: 'delete', error: ERROR_COPY.messageDeleteFailed, submissionId };
    }
    return { ok: true, intent: 'delete', rkey, submissionId };
  }
  return { ok: false, intent: 'unknown', error: ERROR_COPY.messageActionFailed, submissionId };
}
