// Native story data wiring (D38 slice D): connects a signed-in AppSession to
// the slice A-C data layer (SessionSpaceCredentials -> SpacesService ->
// records/blobs/identity -> getStoryFeed/listStoryComments/createStoryComment)
// and adapts slice C FriendsService to the slice B MutualDirectory/MutualVerifier
// seams.
//
// MutualDirectory adapter (documented): candidateMutuals reads the viewer's
// own half via FriendsService.readOwnHalf (own authority roster + own
// membership list) and derives candidates with shared candidateMutualDids -
// valid `role: "friend"` roster records that are also in the own membership
// list (the same candidate set FriendsService.getFriendsState uses).
// verifyMutual calls FriendsService.verifyMutual and exposes only `.mutual`
// (its MutualEvaluation already carries that boolean plus reason/half info).
// Tests: native/test/screens-story-runtime.test.ts.
import type { AccountAgent } from '@atproto/lex-space';
import type { SpaceCredentialProvider } from '@atproto/lex-space';
import {
  candidateMutualDids,
  type OwnHalfEvidence,
} from '../../../shared/mutual-rules';
import {
  MAX_AVATAR_BYTES,
  fetchBlobBytes,
  fetchImageBlob,
  validateImageBytes,
  type BlobBytesSource,
} from '../data/blobs';
import {
  createStoryComment,
  listStoryComments,
  type CommentDeps,
  type CommentListResult,
  type CommentWriteResult,
} from '../data/comments';
import {
  SessionSpaceCredentials,
  type SpaceCredentialLike,
} from '../data/credentials';
import {
  FriendLocalStateStore,
  MemoryFriendStateStorage,
  type FriendStateStorage,
} from '../data/friend-state';
import {
  FriendsService,
  createDeviceFriendsSpaceAdapter,
  type AcceptInviteOptions,
  type FriendIdentityResolver,
  type FriendsSpaceAdapter,
  type FriendsState,
  type InviteResult,
} from '../data/friends';
import { IdentityService } from '../data/identity';
import { InviteClient, type InviteRendezvousClient } from '../data/invites';
import {
  createOwnStory,
  getStoryFeed,
  type AuthorIdentityLookup,
  type BlobRefView,
  type CreateStoryUpload,
  type MutualDirectory,
  type StoryFeedResult,
  type StoryWriteResult,
  type StrongRef,
} from '../data/stories';
import { SpacesService, ownSpaceUri } from '../data/spaces';
import type { AppSession } from '../data/session';
import type { FetchLike } from '../handle-resolver';

export interface StoryPhoto {
  bytes: Uint8Array;
  mimeType: string;
}

/** Structural friend source needed by the story feed and comments seams. */
export interface FriendsMutualSource {
  readOwnHalf(viewerDid: string): Promise<OwnHalfEvidence>;
  verifyMutual(viewerDid: string, otherDid: string): Promise<{ mutual: boolean }>;
}

export interface StoryFriendsSource extends FriendsMutualSource {
  clearMutualCache?: () => void;
}

/**
 * Full slice C FriendsService surface used by the D38 slice F profile hub
 * (friends list, targeted invites, accept/decline/cancel, unfriend and the
 * opportunistic signed-in reconciliation). Kept separate from the narrow
 * story-feed mutual source so slice B/D seams stay unchanged.
 */
export interface ProfileFriendsService {
  getFriendsState(viewerDid: string): Promise<FriendsState>;
  inviteFriend(viewerDid: string, handleOrDid: string): Promise<InviteResult>;
  acceptInvite(
    viewerDid: string,
    inviterDid: string,
    options?: AcceptInviteOptions,
  ): Promise<void>;
  declineInvite(viewerDid: string, inviterDid: string, inviteId?: string): Promise<void>;
  cancelInvite(viewerDid: string, inviteeDid: string, inviteId?: string): Promise<void>;
  unfriend(viewerDid: string, friendDid: string): Promise<void>;
  reconcileOwnFriendChanges(viewerDid: string): Promise<void>;
  clearMutualCache?(): void;
}

/**
 * Adapt slice C FriendsService to slice B's MutualDirectory: candidates come
 * from the viewer's own half (own roster + own membership list) and each
 * candidate is verified by FriendsService.verifyMutual (30 s/5 s cached).
 */
export function createFriendsMutualDirectory(friends: FriendsMutualSource): MutualDirectory {
  return {
    async candidateMutuals(viewerDid: string): Promise<string[]> {
      const ownHalf = await friends.readOwnHalf(viewerDid);
      return candidateMutualDids(ownHalf, viewerDid);
    },
    async verifyMutual(viewerDid: string, otherDid: string): Promise<{ mutual: boolean }> {
      const evaluation = await friends.verifyMutual(viewerDid, otherDid);
      return { mutual: Boolean(evaluation?.mutual) };
    },
  };
}

export type StoryIdentity = AuthorIdentityLookup & {
  getAvatarBytes?(
    did: string,
    options?: { cid?: string; pdsUrl?: string; signal?: AbortSignal },
  ): Promise<{ bytes: Uint8Array; mimeType: string; cid: string } | null>;
};

export interface StoryDataServiceOptions {
  viewerDid: string;
  spaces: SpacesService;
  identity: StoryIdentity;
  friends: FriendsMutualSource;
  /** Test/alternate seam for the personal-space blob reader. */
  openBlobSpace?: (repo: string) => BlobBytesSource;
  now?: () => number;
}

function defaultOpenBlobSpace(spaces: SpacesService): (repo: string) => BlobBytesSource {
  return (repo: string) => {
    const handle = spaces.openOwnSpace(ownSpaceUri(repo));
    const candidate = handle.space as unknown as Partial<BlobBytesSource>;
    if (typeof candidate.getBlob !== 'function') {
      throw new Error('space client does not support blob reads');
    }
    return candidate as BlobBytesSource;
  };
}

/**
 * Story/comments operations for the signed-in viewer. Mirrors the web BFF
 * rules through the slice B functions with the slice C mutual adapter.
 */
export class StoryDataService {
  readonly viewerDid: string;
  readonly spaces: SpacesService;
  readonly identity: StoryIdentity;
  readonly mutuals: MutualDirectory;
  private readonly openBlobSpace: (repo: string) => BlobBytesSource;
  private readonly now: () => number;

  constructor(options: StoryDataServiceOptions) {
    if (typeof options.viewerDid !== 'string' || options.viewerDid.length === 0) {
      throw new TypeError('A viewer DID is required');
    }
    this.viewerDid = options.viewerDid;
    this.spaces = options.spaces;
    this.identity = options.identity;
    this.mutuals = createFriendsMutualDirectory(options.friends);
    this.openBlobSpace = options.openBlobSpace ?? defaultOpenBlobSpace(options.spaces);
    this.now = options.now ?? (() => Date.now());
  }

  get feedDeps(): StoryFeedDepsLike {
    return { spaces: this.spaces, identity: this.identity, mutuals: this.mutuals };
  }

  get commentDeps(): CommentDeps {
    return { spaces: this.spaces, identity: this.identity, mutuals: this.mutuals };
  }

  loadFeed(now: number | string | Date = this.now()): Promise<StoryFeedResult> {
    return getStoryFeed(this.viewerDid, this.feedDeps, { now });
  }

  loadComments(
    storyRef: StrongRef,
    now: number | string | Date = this.now(),
  ): Promise<CommentListResult> {
    return listStoryComments(this.viewerDid, storyRef, this.commentDeps, { now });
  }

  postComment(
    storyRef: StrongRef,
    text: string,
    now: number | string | Date = this.now(),
  ): Promise<CommentWriteResult> {
    return createStoryComment(this.viewerDid, storyRef, text, this.commentDeps, { now });
  }

  /**
   * Create the viewer's own story (D32): blob upload through the session
   * client, explicit submission id as the record rkey, payload/type/limit
   * validation in slice B. Replays with the same id return the existing story.
   */
  createStory(
    upload: CreateStoryUpload,
    options: { submissionId?: string; now?: number | string | Date } = {},
  ): Promise<StoryWriteResult> {
    return createOwnStory(this.viewerDid, upload, { spaces: this.spaces }, options);
  }

  /** Fetch and validate the photo bytes for one story in its owner's space. */
  async loadStoryPhoto(
    story: { repo: string; image: BlobRefView },
    options: { signal?: AbortSignal } = {},
  ): Promise<StoryPhoto> {
    const source = this.openBlobSpace(story.repo);
    const bytes = await fetchBlobBytes(source, {
      repo: story.repo,
      cid: story.image.cid,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const validated = validateImageBytes(bytes);
    return { bytes: validated.bytes, mimeType: validated.mimeType };
  }

  /**
   * Fetch an author avatar: the public profile blob from the PDS when the
   * identity service can supply it, otherwise the author's space profile blob.
   * Best effort: returns null when unavailable, never throws to the UI.
   */
  async loadAvatar(
    repo: string,
    avatar: Pick<BlobRefView, 'cid'>,
    options: { signal?: AbortSignal } = {},
  ): Promise<StoryPhoto | null> {
    if (typeof this.identity.getAvatarBytes === 'function') {
      try {
        const publicBytes = await this.identity.getAvatarBytes(repo, {
          cid: avatar.cid,
          ...(options.signal ? { signal: options.signal } : {}),
        });
        if (publicBytes && publicBytes.bytes.byteLength > 0) {
          return { bytes: publicBytes.bytes, mimeType: publicBytes.mimeType };
        }
      } catch {
        // fall through to the space profile blob
      }
    }
    try {
      const source = this.openBlobSpace(repo);
      const validated = await fetchImageBlob(source, {
        repo,
        cid: avatar.cid,
        maxBytes: MAX_AVATAR_BYTES,
        ...(options.signal ? { signal: options.signal } : {}),
      });
      return { bytes: validated.bytes, mimeType: validated.mimeType };
    } catch {
      return null;
    }
  }
}

// Small structural alias keeping the StoryFeedDeps shape without exporting
// slice B internals from this module.
export interface StoryFeedDepsLike {
  spaces: SpacesService;
  identity: StoryIdentity;
  mutuals: MutualDirectory;
}

/** Credential manager surface the app needs (SessionSpaceCredentials in prod). */
export interface StoryCredentialManager<C extends SpaceCredentialLike = SpaceCredentialLike> {
  toSpaceCredentialProvider(): SpaceCredentialProvider;
  clear(): void;
}

export interface StoryRuntime {
  readonly session: AppSession;
  readonly viewerDid: string;
  readonly credentials: StoryCredentialManager;
  readonly spaces: SpacesService;
  readonly identity: StoryIdentity;
  readonly friends: StoryFriendsSource;
  /** Full friends service for the profile hub (slice F); same instance as `friends` by default. */
  readonly friendsService: ProfileFriendsService;
  readonly data: StoryDataService;
  createStory(
    upload: CreateStoryUpload,
    options?: { submissionId?: string; now?: number | string | Date },
  ): Promise<StoryWriteResult>;
  dispose(): void;
}

/**
 * App-private non-secret storage for friend observations (D34/D38): the
 * WebView's local storage when available (shape-validated by
 * FriendLocalStateStore on read), otherwise the in-memory fallback.
 */
export function defaultFriendStateStorage(): FriendStateStorage {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (storage) {
      return {
        read: (key: string) => storage.getItem(key),
        write: (key: string, value: string) => {
          storage.setItem(key, value);
        },
        remove: (key: string) => {
          storage.removeItem(key);
        },
      };
    }
  } catch {
    // storage unavailable (private mode / non-browser test environment)
  }
  return new MemoryFriendStateStorage();
}

export interface CreateStoryRuntimeOptions {
  now?: () => number;
  fetch?: FetchLike;
  friendState?: FriendLocalStateStore;
  invites?: InviteRendezvousClient;
  openBlobSpace?: (repo: string) => BlobBytesSource;
  credentialsFactory?: (session: AppSession) => StoryCredentialManager;
  spacesFactory?: (
    session: AppSession,
    credentials: StoryCredentialManager,
  ) => SpacesService;
  identityFactory?: (session: AppSession, now: () => number) => StoryIdentity;
  friendsFactory?: (input: {
    session: AppSession;
    spaces: SpacesService;
    identity: StoryIdentity;
    invites: InviteRendezvousClient;
    friendState: FriendLocalStateStore;
    now: () => number;
  }) => StoryFriendsSource;
  friendsServiceFactory?: (input: {
    session: AppSession;
    spaces: SpacesService;
    identity: StoryIdentity;
    invites: InviteRendezvousClient;
    friendState: FriendLocalStateStore;
    now: () => number;
  }) => ProfileFriendsService;
}

/**
 * Build the signed-in data runtime:
 *   AppSession -> SessionSpaceCredentials -> SpacesService (shared credential
 *   provider) + IdentityService + FriendsService -> StoryDataService.
 * Everything is constructed lazily; no network call happens at build time.
 */
export function createStoryRuntime(
  session: AppSession,
  options: CreateStoryRuntimeOptions = {},
): StoryRuntime {
  const now = options.now ?? (() => Date.now());
  const credentials: StoryCredentialManager =
    options.credentialsFactory?.(session) ??
    new SessionSpaceCredentials({
      agent: session.agent as AccountAgent,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  const spaces =
    options.spacesFactory?.(session, credentials) ??
    new SpacesService({
      did: session.did,
      client: session.client,
      agent: session.agent as AccountAgent,
      openOptions: { credentialProvider: credentials.toSpaceCredentialProvider() },
    });
  const identity: StoryIdentity =
    options.identityFactory?.(session, now) ??
    new IdentityService({
      ...(options.fetch ? { fetch: options.fetch } : {}),
      now,
    });
  const friendState =
    options.friendState ?? new FriendLocalStateStore({ storage: defaultFriendStateStorage() });
  const invites: InviteRendezvousClient =
    options.invites ?? new InviteClient({ session: session.oauthSession, now });
  const spaceAdapter: FriendsSpaceAdapter = createDeviceFriendsSpaceAdapter({
    spacesFor: () => spaces,
  });
  const friendsInput = {
    session,
    spaces,
    identity,
    invites,
    friendState,
    now,
  };
  const friendsService: ProfileFriendsService =
    options.friendsServiceFactory?.(friendsInput) ??
    new FriendsService({
      space: spaceAdapter,
      invites,
      friendState,
      identity: identity as unknown as FriendIdentityResolver,
      now,
    });
  const friends: StoryFriendsSource =
    options.friendsFactory?.(friendsInput) ?? (friendsService as unknown as StoryFriendsSource);
  const data = new StoryDataService({
    viewerDid: session.did,
    spaces,
    identity,
    friends,
    ...(options.openBlobSpace ? { openBlobSpace: options.openBlobSpace } : {}),
    now,
  });
  let disposed = false;
  return {
    session,
    viewerDid: session.did,
    credentials,
    spaces,
    identity,
    friends,
    friendsService,
    data,
    createStory(upload, options = {}) {
      return data.createStory(upload, options);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      try {
        credentials.clear();
      } catch {
        // best effort
      }
      try {
        friends.clearMutualCache?.();
      } catch {
        // best effort
      }
      if ((friendsService as unknown) !== (friends as unknown)) {
        try {
          friendsService.clearMutualCache?.();
        } catch {
          // best effort
        }
      }
      const identityWithCache = identity as StoryIdentity & { clearCache?: () => void };
      try {
        identityWithCache.clearCache?.();
      } catch {
        // best effort
      }
    },
  };
}
