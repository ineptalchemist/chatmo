import { describe, expect, it } from 'vitest';
import {
  buildSettingsSessionsView,
  parseSessionSettingsForm,
} from './settings-sessions-view';

const summaries = [
  {
    id: 'sa_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    createdAt: '2025-02-01T12:00:00.000Z',
    lastUsedAt: '2025-02-01T13:45:00.000Z',
    expiresAt: '2025-03-03T12:00:00.000Z',
    isCurrent: true,
  },
  {
    id: 'sa_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    createdAt: '2025-01-31T06:30:00.000Z',
    lastUsedAt: '2025-02-01T08:15:00.000Z',
    expiresAt: '2025-03-02T06:30:00.000Z',
    isCurrent: false,
  },
];

describe('session settings view', () => {
  it('formats safe summaries in explicit UTC and keeps current status', () => {
    const view = buildSettingsSessionsView({
      summaries,
      now: Date.parse('2025-02-01T12:00:00.000Z'),
    });

    expect(view.rows).toEqual([
      {
        id: summaries[0]!.id,
        createdLabel: '2025-02-01 12:00 UTC',
        lastUsedLabel: '2025-02-01 13:45 UTC',
        expiresLabel: '2025-03-03 12:00 UTC',
        isCurrent: true,
      },
      {
        id: summaries[1]!.id,
        createdLabel: '2025-01-31 06:30 UTC',
        lastUsedLabel: '2025-02-01 08:15 UTC',
        expiresLabel: '2025-03-02 06:30 UTC',
        isCurrent: false,
      },
    ]);
    expect(view.countLabel).toBe('2 active web sessions');
    expect(view.empty).toBe(false);
  });

  it('uses fixed copy for errors and empty state', () => {
    expect(
      buildSettingsSessionsView({
        summaries: [],
        now: 0,
        error: 'load-failed',
        status: 'revoked',
      }),
    ).toMatchObject({
      empty: true,
      countLabel: '0 active web sessions',
      alert: "Couldn't load your sessions. Refresh to try again.",
      status: 'That session was signed out.',
    });
  });

  it('parses only the two exact native form shapes', () => {
    const revoke = new FormData();
    revoke.set('intent', 'revoke');
    revoke.set('session', summaries[1]!.id);
    expect(parseSessionSettingsForm(revoke)).toEqual({
      ok: true,
      intent: 'revoke',
      session: summaries[1]!.id,
    });

    const all = new FormData();
    all.set('intent', 'revoke-all');
    expect(parseSessionSettingsForm(all)).toEqual({ ok: true, intent: 'revoke-all' });
  });

  it.each([
    { entries: [] },
    { entries: [['intent', 'unknown']] },
    { entries: [['intent', 'revoke']] },
    { entries: [['intent', 'revoke'], ['session', 'raw-cookie-or-hash']] },
    { entries: [['intent', 'revoke'], ['session', summaries[1]!.id], ['extra', 'no']] },
    { entries: [['intent', 'revoke-all'], ['session', summaries[1]!.id]] },
  ])('rejects an unsafe or unknown form shape', ({ entries }) => {
    const form = new FormData();
    for (const [key, value] of entries) form.append(key!, value!);
    expect(parseSessionSettingsForm(form)).toEqual({ ok: false });
  });
});
