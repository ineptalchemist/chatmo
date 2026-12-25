// Invite rendezvous XRPC method lexicons: on-disk schemas, INVITE_NSIDS parity
// and generated schema validation. Tests: this file (Vitest unit tier).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INVITE_NSIDS } from './rendezvous-xrpc';
import {
  inviteAbort,
  inviteAck,
  inviteCancel,
  inviteClaim,
  inviteConfirm,
  inviteCreate,
  inviteDecline,
  inviteList,
} from './lexicons';

const ACTIONS = [
  'create',
  'list',
  'claim',
  'confirm',
  'abort',
  'decline',
  'cancel',
  'ack',
] as const;

const FILE_BY_ACTION: Record<(typeof ACTIONS)[number], string> = {
  create: 'inviteCreate.json',
  list: 'inviteList.json',
  claim: 'inviteClaim.json',
  confirm: 'inviteConfirm.json',
  abort: 'inviteAbort.json',
  decline: 'inviteDecline.json',
  cancel: 'inviteCancel.json',
  ack: 'inviteAck.json',
};

type SchemaObject = {
  type: string;
  required?: string[];
  nullable?: string[];
  properties?: Record<string, Record<string, unknown>>;
  enum?: string[];
  items?: Record<string, unknown>;
  minimum?: number;
  maximum?: number;
};

type LexiconDoc = {
  lexicon: number;
  id: string;
  defs: {
    main: {
      type: 'query' | 'procedure';
      parameters?: { type: string; properties?: Record<string, Record<string, unknown>> };
      input?: { encoding: string; schema: SchemaObject };
      output: { encoding: string; schema: SchemaObject };
      errors?: { name: string; description: string }[];
    };
    inviteView?: SchemaObject;
  };
};

function load(action: (typeof ACTIONS)[number]): LexiconDoc {
  const url = new URL(`../../lexicons/space/chatmo/${FILE_BY_ACTION[action]}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as LexiconDoc;
}

const INVITE_VIEW_FIELDS = [
  'id',
  'inviterDid',
  'inviteeDid',
  'status',
  'createdAt',
  'expiresAt',
  'respondedAt',
  'claimExpiresAt',
  'requiresSecret',
];

function inviteViewSchema(doc: LexiconDoc): SchemaObject {
  const def = doc.defs.inviteView;
  expect(def, `${doc.id} defines #inviteView`).toBeDefined();
  return def as SchemaObject;
}

function inviteView(overrides: Record<string, unknown> = {}) {
  return {
    id: 'abcdefghijklmnopqrstuv',
    inviterDid: 'did:plc:alice',
    inviteeDid: 'did:plc:bob',
    status: 'pending',
    createdAt: '2026-12-25T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    requiresSecret: false,
    ...overrides,
  };
}

describe('space.chatmo.invite* XRPC method lexicons', () => {
  it('authors exactly the eight INVITE_NSIDS documents', () => {
    expect(Object.values(INVITE_NSIDS).sort()).toEqual(
      ACTIONS.map((action) => ({
        create: 'space.chatmo.inviteCreate',
        list: 'space.chatmo.inviteList',
        claim: 'space.chatmo.inviteClaim',
        confirm: 'space.chatmo.inviteConfirm',
        abort: 'space.chatmo.inviteAbort',
        decline: 'space.chatmo.inviteDecline',
        cancel: 'space.chatmo.inviteCancel',
        ack: 'space.chatmo.inviteAck',
      })[action]).sort(),
    );
    for (const action of ACTIONS) {
      const doc = load(action);
      expect(doc.lexicon).toBe(1);
      expect(doc.id).toBe(INVITE_NSIDS[action]);
    }
  });

  it('uses query only for inviteList and procedure for the seven POST methods', () => {
    for (const action of ACTIONS) {
      const doc = load(action);
      expect(doc.defs.main.type, doc.id).toBe(action === 'list' ? 'query' : 'procedure');
    }
  });

  it('models the invite view field set, nullable fields, statuses and timestamps', () => {
    for (const action of ACTIONS) {
      const doc = load(action);
      const main = doc.defs.main;
      // inviteCancel and inviteAck return their own ad-hoc shapes, not an invite view.
      const referencesView = action !== 'cancel' && action !== 'ack';
      if (!referencesView) {
        expect(doc.defs.inviteView, `${doc.id} needs no inviteView`).toBeUndefined();
        continue;
      }
      if (action === 'list') {
        const items = main.output.schema.properties?.invites?.items as
          | Record<string, unknown>
          | undefined;
        expect(items?.ref).toBe('#inviteView');
      } else {
        expect(main.output.schema.properties?.invite).toMatchObject({ ref: '#inviteView' });
      }
      const view = inviteViewSchema(doc);
      expect(view.type).toBe('object');
      expect(view.required).toEqual([
        'id',
        'inviterDid',
        'inviteeDid',
        'status',
        'createdAt',
        'expiresAt',
        'requiresSecret',
      ]);
      expect(view.nullable).toEqual(['inviteeDid']);
      expect(Object.keys(view.properties ?? {}).sort()).toEqual([...INVITE_VIEW_FIELDS].sort());
      expect(view.properties?.status).toMatchObject({
        type: 'string',
        enum: ['pending', 'accepting', 'accepted', 'declined'],
      });
      for (const field of ['inviterDid', 'inviteeDid']) {
        expect(view.properties?.[field]).toMatchObject({ type: 'string', format: 'did' });
      }
      for (const field of ['createdAt', 'expiresAt', 'respondedAt', 'claimExpiresAt']) {
        expect(view.properties?.[field]).toMatchObject({ type: 'string', format: 'datetime' });
      }
      expect(view.properties?.requiresSecret).toMatchObject({ type: 'boolean' });
    }
  });

  it('models inviteList query parameters and paginated output', () => {
    const main = load('list').defs.main;
    expect(main.parameters?.properties?.direction).toMatchObject({
      type: 'string',
      enum: ['incoming', 'outgoing', 'all'],
    });
    expect(main.parameters?.properties?.limit).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 100,
    });
    expect(main.parameters?.properties?.cursor).toMatchObject({ type: 'string' });
    expect(main.output.encoding).toBe('application/json');
    expect(main.output.schema.required).toEqual(['invites']);
    expect(main.output.schema.properties?.invites).toMatchObject({ type: 'array' });
    expect(main.output.schema.properties?.nextCursor).toMatchObject({ type: 'string' });
    expect(main.input).toBeUndefined();

    const params = inviteList.parameters.fromURLSearchParams('direction=incoming&limit=10');
    expect(params).toEqual({ direction: 'incoming', limit: 10 });
    expect(() => inviteList.parameters.fromURLSearchParams('direction=sideways')).toThrow();
    expect(() => inviteList.parameters.fromURLSearchParams('limit=0')).toThrow();
    expect(() => inviteList.parameters.fromURLSearchParams('limit=101')).toThrow();
  });

  it('models each action input and action-specific output', () => {
    const create = load('create').defs.main;
    expect(Object.keys(create.input?.schema.properties ?? {})).toEqual(['inviteeDid']);
    expect(create.input?.schema.required).toBeUndefined();
    expect(create.input?.encoding).toBe('application/json');
    expect(create.output.schema.required).toEqual(['invite', 'secret', 'reused']);
    expect(create.output.schema.nullable).toEqual(['secret']);
    expect(create.output.schema.properties?.secret).toMatchObject({ type: 'string' });
    expect(create.output.schema.properties?.reused).toMatchObject({ type: 'boolean' });

    for (const action of ['claim', 'abort', 'decline'] as const) {
      const main = load(action).defs.main;
      expect(main.input?.encoding, action).toBe('application/json');
      expect(main.input?.schema.required, action).toEqual(['id']);
      expect(Object.keys(main.input?.schema.properties ?? {}).sort(), action).toEqual([
        'id',
        'secret',
      ]);
      expect(main.output.schema.required, action).toEqual(['invite']);
    }

    for (const action of ['confirm', 'cancel', 'ack'] as const) {
      const main = load(action).defs.main;
      expect(main.input?.encoding, action).toBe('application/json');
      expect(main.input?.schema.required, action).toEqual(['id']);
      expect(Object.keys(main.input?.schema.properties ?? {}), action).toEqual(['id']);
    }

    const cancel = load('cancel').defs.main;
    expect(cancel.output.schema.required).toEqual(['id', 'status']);
    expect(cancel.output.schema.properties?.status).toMatchObject({
      type: 'string',
      enum: ['cancelled'],
    });

    const ack = load('ack').defs.main;
    expect(ack.output.schema.required).toEqual(['id', 'acknowledged']);
    expect(ack.output.schema.properties?.acknowledged).toMatchObject({ type: 'boolean' });
  });

  it('declares the handler error names per method', () => {
    const errorNames = (action: (typeof ACTIONS)[number]) =>
      (load(action).defs.main.errors ?? []).map((error) => error.name);
    for (const action of ACTIONS) {
      const doc = load(action);
      expect(doc.defs.main.errors?.every((error) => error.description.length > 0), doc.id).toBe(
        true,
      );
      for (const shared of ['InvalidRequest', 'Unauthorized', 'ServiceUnavailable', 'InternalError']) {
        expect(errorNames(action), `${doc.id} ${shared}`).toContain(shared);
      }
      if (action === 'list') {
        expect(errorNames(action)).not.toContain('PayloadTooLarge');
        expect(errorNames(action)).not.toContain('NotFound');
      } else {
        expect(errorNames(action)).toContain('PayloadTooLarge');
      }
    }
    expect(errorNames('create')).toContain('RateLimited');
    for (const action of ['claim', 'confirm', 'abort', 'decline', 'cancel', 'ack'] as const) {
      expect(errorNames(action), action).toContain('NotFound');
      expect(errorNames(action), action).toContain('Conflict');
    }
  });

  it('generated schemas validate what the rendezvous store emits', () => {
    const view = inviteView();
    const accepting = inviteView({
      status: 'accepting',
      claimExpiresAt: '2026-12-25T00:02:00.000Z',
    });
    const accepted = inviteView({
      status: 'accepted',
      respondedAt: '2026-12-25T00:00:30.000Z',
    });
    const open = inviteView({ inviteeDid: null, requiresSecret: true });

    for (const candidate of [view, accepting, accepted, open]) {
      const parsed = inviteCreate.output.schema?.safeParse({
        invite: candidate,
        secret: candidate === open ? 's'.repeat(43) : null,
        reused: false,
      });
      expect(parsed?.success, JSON.stringify(candidate)).toBe(true);
    }
    expect(
      inviteCreate.output.schema?.safeParse({
        invite: inviteView({ status: 'cancelled' }),
        secret: null,
        reused: false,
      }).success,
    ).toBe(false);
    expect(
      inviteCreate.output.schema?.safeParse({
        invite: inviteView({ inviteeDid: undefined }),
        secret: null,
        reused: false,
      }).success,
    ).toBe(false);

    expect(
      inviteList.output.schema?.safeParse({ invites: [view] }).success,
    ).toBe(true);
    expect(
      inviteList.output.schema?.safeParse({ invites: [view], nextCursor: 'cursor' }).success,
    ).toBe(true);
    expect(inviteList.output.schema?.safeParse({ invites: [view], nextCursor: 3 }).success).toBe(
      false,
    );

    for (const action of ['claim', 'confirm', 'abort', 'decline'] as const) {
      const schema = {
        claim: inviteClaim,
        confirm: inviteConfirm,
        abort: inviteAbort,
        decline: inviteDecline,
      }[action];
      expect(schema.output.schema?.safeParse({ invite: accepting }).success, action).toBe(true);
      expect(schema.output.schema?.safeParse({ invite: null }).success, action).toBe(false);
    }

    for (const action of ['claim', 'abort', 'decline'] as const) {
      const schema = { claim: inviteClaim, abort: inviteAbort, decline: inviteDecline }[action];
      expect(schema.input.schema?.safeParse({ id: view.id }).success, action).toBe(true);
      expect(schema.input.schema?.safeParse({ id: view.id, secret: 'x'.repeat(43) }).success, action).toBe(
        true,
      );
      expect(schema.input.schema?.safeParse({}).success, action).toBe(false);
    }
    for (const action of ['confirm', 'cancel', 'ack'] as const) {
      const schema = { confirm: inviteConfirm, cancel: inviteCancel, ack: inviteAck }[action];
      expect(schema.input.schema?.safeParse({ id: view.id }).success, action).toBe(true);
      expect(schema.input.schema?.safeParse({ id: 5 }).success, action).toBe(false);
    }

    expect(inviteCancel.output.schema?.safeParse({ id: view.id, status: 'cancelled' }).success).toBe(
      true,
    );
    expect(inviteCancel.output.schema?.safeParse({ id: view.id, status: 'pending' }).success).toBe(
      false,
    );
    expect(inviteAck.output.schema?.safeParse({ id: view.id, acknowledged: true }).success).toBe(
      true,
    );
    expect(inviteAck.output.schema?.safeParse({ id: view.id, acknowledged: false }).success).toBe(
      true,
    );
    expect(inviteAck.output.schema?.safeParse({ id: view.id }).success).toBe(false);

    expect(inviteCreate.input.schema?.safeParse({}).success).toBe(true);
    expect(inviteCreate.input.schema?.safeParse({ inviteeDid: 'did:plc:bob' }).success).toBe(true);
    expect(inviteCreate.input.schema?.safeParse({ inviteeDid: 'bob' }).success).toBe(false);
  });

  it('generated modules expose the INVITE_NSIDS and method kinds', () => {
    const modules = {
      create: inviteCreate,
      list: inviteList,
      claim: inviteClaim,
      confirm: inviteConfirm,
      abort: inviteAbort,
      decline: inviteDecline,
      cancel: inviteCancel,
      ack: inviteAck,
    } as const;
    for (const action of ACTIONS) {
      expect(modules[action].nsid).toBe(INVITE_NSIDS[action]);
      expect(modules[action].type).toBe(action === 'list' ? 'query' : 'procedure');
    }
  });
});
