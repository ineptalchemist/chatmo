// Pure D42 #86 session-settings render model and parser. It accepts only safe
// summaries and fixed copy; auth, cookies and database work stay in the route.
// Tests: settings-sessions-view.unit.test.ts.
import type { AppSessionSummary } from '../session';

export const SESSION_SETTINGS_COPY = {
  loadFailed: "Couldn't load your sessions. Refresh to try again.",
  actionFailed: "Couldn't update your sessions. Try again.",
  invalidAction: "That session action isn't available.",
  currentSession: "You can't revoke the session you're using. Sign out everywhere instead.",
  revoked: 'That session was signed out.',
} as const;

export type SessionSettingsError = 'load-failed' | 'action-failed' | 'invalid-action' | 'current-session';
export type SessionSettingsStatus = 'revoked';

export interface SessionSettingsRow {
  id: string;
  createdLabel: string;
  lastUsedLabel: string;
  expiresLabel: string;
  isCurrent: boolean;
}

export interface SessionSettingsView {
  rows: readonly SessionSettingsRow[];
  countLabel: string;
  empty: boolean;
  alert: string | null;
  status: string | null;
}

interface BuildSettingsSessionsViewInput {
  summaries: readonly AppSessionSummary[];
  now: number;
  error?: SessionSettingsError;
  status?: SessionSettingsStatus;
}

function formatUtcLabel(value: string): string {
  const iso = new Date(value).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

const ERRORS: Record<SessionSettingsError, string> = {
  'load-failed': SESSION_SETTINGS_COPY.loadFailed,
  'action-failed': SESSION_SETTINGS_COPY.actionFailed,
  'invalid-action': SESSION_SETTINGS_COPY.invalidAction,
  'current-session': SESSION_SETTINGS_COPY.currentSession,
};

const STATUSES: Record<SessionSettingsStatus, string> = {
  revoked: SESSION_SETTINGS_COPY.revoked,
};

export function buildSettingsSessionsView(input: BuildSettingsSessionsViewInput): SessionSettingsView {
  // The clock is intentionally explicit even though v1 uses absolute UTC
  // labels. That keeps the view pure when future copy becomes relative.
  void input.now;
  const rows = Object.freeze(
    input.summaries.map((summary) =>
      Object.freeze({
        id: summary.id,
        createdLabel: formatUtcLabel(summary.createdAt),
        lastUsedLabel: formatUtcLabel(summary.lastUsedAt),
        expiresLabel: formatUtcLabel(summary.expiresAt),
        isCurrent: summary.isCurrent,
      }),
    ),
  );
  const count = rows.length;
  return Object.freeze({
    rows,
    countLabel: `${count} active web ${count === 1 ? 'session' : 'sessions'}`,
    empty: count === 0,
    alert: input.error ? ERRORS[input.error] : null,
    status: input.status ? STATUSES[input.status] : null,
  });
}

export type ParsedSessionSettingsForm =
  | { ok: true; intent: 'revoke'; session: string }
  | { ok: true; intent: 'revoke-all' }
  | { ok: false };

const ACTION_ID = /^sa_[0-9a-f]{32}$/;

export function parseSessionSettingsForm(form: FormData): ParsedSessionSettingsForm {
  const entries = Array.from(form.entries());
  if (entries.some(([, value]) => typeof value !== 'string')) return { ok: false };
  if (entries.length === 1 && entries[0]?.[0] === 'intent' && entries[0][1] === 'revoke-all') {
    return { ok: true, intent: 'revoke-all' };
  }
  if (entries.length !== 2) return { ok: false };
  const values = new Map(entries as [string, string][]);
  const intent = values.get('intent');
  const session = values.get('session');
  if (
    values.size !== 2 ||
    intent !== 'revoke' ||
    typeof session !== 'string' ||
    !ACTION_ID.test(session)
  ) {
    return { ok: false };
  }
  return { ok: true, intent: 'revoke', session };
}
