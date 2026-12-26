// Native app controller (D38 slices D/E/F): routing between the session-restore
// splash, onboarding/sign-in, the stories rail, the expanded story, the D18
// comments sheet, the D35 composer popup (camera/gallery pick, preview,
// caption, D32 submit lock and submission id) and the profile hub (identity,
// friends/invites, settings sign-out). Owns the signed-in StoryRuntime
// (slice A-C wiring), photo object-URL stores and refresh-on-resume. DOM is
// plain TypeScript. Main wires Capacitor listeners to
// handleCallbackUrl/refreshOnResume.
import type { OAuthSession } from '@atproto/oauth-client';
import { parseCallbackUrl } from '../oauth-client';
import { SessionManager, type AppSession, type SessionLike } from '../data/session';
import {
  RESTORE_SLOW_AFTER_MS,
  restoringSplashState,
} from '../views/splash';
import {
  classifyCallbackFailure,
  classifySignInError,
  hasCallbackDenial,
  initialOnboardingState,
  onboardingError,
  onboardingErrorState,
  onboardingHandleChanged,
  signedOutOnboardingState,
  submitOnboardingSignIn,
  type OnboardingState,
} from '../views/onboarding';
import {
  STORIES_RAIL_COPY,
  buildStoriesRailState,
  loadingRailState,
  railErrorState,
  railRefreshFailed,
  railRefreshing,
  type StoriesRailState,
} from '../views/stories-rail';
import {
  STORY_VIEW_COPY,
  refreshStoryViewTime,
  selectStoryView,
  withStoryComments,
  withStoryPhoto,
  type StoryPhotoState,
  type StoryTarget,
  type StoryViewState,
} from '../views/story-view';
import {
  beginCommentPost,
  closeCommentsSheet,
  commentDraftChanged,
  commentsLoadFailed,
  commentsLoaded,
  commentsPostFailed,
  commentsPostSucceeded,
  commentsRetry,
  initialCommentsSheetState,
  openCommentsSheet,
  type CommentsSheetState,
} from '../views/comments-sheet';
import {
  beginSubmit,
  captionDraftChanged,
  closedComposerState,
  closeComposer,
  openComposer,
  pickFailed,
  pickSucceeded,
  startPick,
  submitFailed,
  submitSucceeded,
  type ComposerPickSource,
  type ComposerState,
} from '../views/composer';
import {
  initialProfileState,
  loadingProfileState,
  profileFriendsUpdated,
  profileLoadFailed,
  profileLoaded,
  profileRefreshing,
  withProfileIdentity,
  type ProfileHubState,
  type ProfileIdentityFields,
} from '../views/profile';
import {
  beginUnfriend,
  cancelUnfriend,
  requestUnfriend,
  unfriendFailed,
  unfriendSucceeded,
} from '../views/profile-friends';
import {
  addFriendFailed,
  addFriendInputChanged,
  addFriendSucceeded,
  pendingAddFriendTarget,
  submitAddFriend,
} from '../views/profile-add-friend';
import {
  beginInviteAction,
  inviteActionFailed,
  inviteActionSucceeded,
  type InvitePendingAction,
} from '../views/profile-invites';
import {
  PROFILE_SETTINGS_COPY,
  beginSignOut,
  cancelSignOut,
  requestSignOut,
  signOutFailed,
} from '../views/profile-settings';
import type { StrongRef } from '../data/stories';
import { mountAppShell, type AppShellHandle } from './app-shell';
import { mountComposerScreen, type ComposerScreenHandle } from './composer-screen';
import { createCapacitorImagePicker, type ImagePicker } from './image-picker';
import { mountOnboardingScreen, type OnboardingScreenHandle } from './onboarding-screen';
import { mountProfileScreen, type ProfileScreenHandle } from './profile-screen';
import { mountRailScreen, type RailScreenHandle } from './rail-screen';
import { mountSplashScreen, type SplashScreenHandle } from './splash-screen';
import { mountStoryScreen, type StoryScreenHandle } from './story-screen';
import { PhotoUrlStore } from './photo-urls';
import { clearNode } from './dom';
import type { StoryRuntime } from './story-runtime';

export interface AppAuth {
  startSignIn(handle: string): Promise<string>;
  handleCallback(rawUrl: string): Promise<OAuthSession>;
  restoreSession(): Promise<OAuthSession | null>;
  /** Revoke at the PDS when possible, then wipe local secrets (D36). */
  signOut(): Promise<{ revoked: boolean }>;
}

export interface AppControllerOptions {
  root: HTMLElement;
  auth: AppAuth;
  createRuntime(session: AppSession): StoryRuntime;
  openBrowser(url: string): Promise<void>;
  closeBrowser?: () => Promise<void>;
  picker?: ImagePicker;
  now?: () => number;
  isOffline?: () => boolean;
  /** Test seam for wrapping a restored OAuth session into an AppSession. */
  createSession?: (oauthSession: SessionLike) => AppSession;
}

type AppPhase = 'splash' | 'onboarding' | 'rail' | 'profile' | 'story' | 'composer';

export class AppController {
  private readonly root: HTMLElement;
  private readonly options: AppControllerOptions;
  private readonly sessionManager: SessionManager;
  private readonly now: () => number;
  private readonly isOffline: () => boolean;
  private readonly picker: ImagePicker;

  private phase: AppPhase = 'splash';
  private runtime: StoryRuntime | null = null;
  private photos: PhotoUrlStore | null = null;
  private avatars: PhotoUrlStore | null = null;

  private splashScreen: SplashScreenHandle | null = null;
  private splashStartedAt = 0;
  private splashSlowTimer: ReturnType<typeof setTimeout> | null = null;

  private onboardingState: OnboardingState = initialOnboardingState();
  private onboardingScreen: OnboardingScreenHandle | null = null;
  private pendingHandle = '';

  private shell: AppShellHandle | null = null;
  private railScreen: RailScreenHandle | null = null;
  private railState: StoriesRailState | null = null;
  private profileScreen: ProfileScreenHandle | null = null;
  private profileState: ProfileHubState | null = null;
  private profileSeq = 0;
  private ownProfile: ProfileIdentityFields = {};
  private storyScreen: StoryScreenHandle | null = null;
  private storyView: StoryViewState = { status: 'loading' };
  private storyTarget: StoryTarget | null = null;
  private commentsSheet: CommentsSheetState = initialCommentsSheetState();

  private composer: ComposerState = closedComposerState();
  private composerScreen: ComposerScreenHandle | null = null;
  private composerTrigger: ComposerPickSource | null = null;
  private pickSeq = 0;
  private composerSeq = 0;

  private photoUnsub: (() => void) | null = null;
  private feedSeq = 0;
  private commentsSeq = 0;
  private callbackBusy = false;

  constructor(options: AppControllerOptions) {
    this.options = options;
    this.root = options.root;
    this.sessionManager = new SessionManager(
      options.createSession
        ? { createSession: (oauthSession) => options.createSession!(oauthSession) }
        : {},
    );
    this.now = options.now ?? (() => Date.now());
    this.isOffline =
      options.isOffline ??
      (() => typeof navigator !== 'undefined' && navigator.onLine === false);
    this.picker = options.picker ?? createCapacitorImagePicker();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.refreshOnResume();
      });
    }
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async start(): Promise<void> {
    await this.restoreSession();
  }

  async restoreSession(): Promise<void> {
    if (this.phase === 'rail' || this.phase === 'story' || this.phase === 'composer') return;
    this.showSplash();
    try {
      const oauthSession = await this.options.auth.restoreSession();
      if (this.phase !== 'splash') return;
      if (!oauthSession) {
        this.showOnboarding(initialOnboardingState());
        return;
      }
      await this.establishSession(oauthSession);
    } catch {
      if (this.phase !== 'splash') return;
      const code = this.isOffline() ? 'offline' : 'restore_failed';
      this.showOnboarding(onboardingErrorState('', onboardingError(code)));
    }
  }

  async handleCallbackUrl(rawUrl: string): Promise<void> {
    if (!parseCallbackUrl(rawUrl)) return;
    if (this.callbackBusy) return;
    this.callbackBusy = true;
    try {
      if (this.phase !== 'rail' && this.phase !== 'story' && this.phase !== 'composer') {
        if (this.phase !== 'splash' || !this.splashScreen) this.showSplash();
      }
      if (hasCallbackDenial(rawUrl)) {
        this.showOnboarding(
          onboardingErrorState(this.pendingHandle, classifyCallbackFailure(rawUrl)),
        );
        return;
      }
      let oauthSession: OAuthSession;
      try {
        oauthSession = await this.options.auth.handleCallback(rawUrl);
      } catch (error) {
        const failure = this.isOffline()
          ? onboardingError('offline')
          : classifyCallbackFailure(rawUrl, error);
        this.showOnboarding(onboardingErrorState(this.pendingHandle, failure));
        return;
      }
      this.pendingHandle = '';
      await this.establishSession(oauthSession);
    } finally {
      this.callbackBusy = false;
      try {
        await this.options.closeBrowser?.();
      } catch {
        // best effort close of the Custom Tab
      }
    }
  }

  refreshOnResume(): void {
    if (this.phase === 'rail') {
      void this.refreshRail();
    } else if (this.phase === 'profile') {
      void this.refreshProfile();
    } else if (this.phase === 'story') {
      void this.refreshStoryOnResume();
    }
  }

  // Android hardware back: close the composer/sheet/story, leave profile to
  // the rail, otherwise leave to the platform.
  goBack(): boolean {
    if (this.phase === 'composer') {
      this.cancelComposer();
      return true;
    }
    if (this.phase === 'story') {
      if (this.commentsSheet.open) this.closeStoryComments();
      else this.closeStory();
      return true;
    }
    if (this.phase === 'profile') {
      this.closeProfile();
      return true;
    }
    return false;
  }

  private async establishSession(oauthSession: OAuthSession): Promise<void> {
    this.teardownView();
    this.releaseRuntime();
    let appSession: AppSession;
    try {
      appSession = await this.sessionManager.establish(oauthSession);
    } catch {
      this.showOnboarding(onboardingErrorState('', onboardingError('unexpected')));
      return;
    }
    let runtime: StoryRuntime;
    try {
      runtime = this.options.createRuntime(appSession);
    } catch {
      this.showOnboarding(onboardingErrorState('', onboardingError('unexpected')));
      return;
    }
    this.runtime = runtime;
    this.setupPhotoStores(runtime);
    this.phase = 'rail';
    this.mountShell();
    await this.loadFeedInitial();
  }

  private setupPhotoStores(runtime: StoryRuntime): void {
    this.photos = new PhotoUrlStore({
      load: (repo, cid) => runtime.data.loadStoryPhoto({ repo, image: { cid, mimeType: '', size: 0 } }),
    });
    this.avatars = new PhotoUrlStore({
      load: async (repo, cid) => {
        const avatar = await runtime.data.loadAvatar(repo, { cid });
        if (!avatar) throw new Error('avatar unavailable');
        return avatar;
      },
    });
  }

  private releaseRuntime(): void {
    if (this.runtime) {
      try {
        this.runtime.dispose();
      } catch {
        // best effort
      }
      this.runtime = null;
      void this.sessionManager.clear();
    }
    this.ownProfile = {};
    this.profileState = null;
    this.photos?.dispose();
    this.photos = null;
    this.avatars?.dispose();
    this.avatars = null;
  }

  // -------------------------------------------------------------------------
  // View teardown / rendering
  // -------------------------------------------------------------------------

  private teardownView(): void {
    if (this.splashSlowTimer !== null) {
      clearTimeout(this.splashSlowTimer);
      this.splashSlowTimer = null;
    }
    this.profileSeq += 1;
    this.pickSeq += 1;
    this.composerSeq += 1;
    this.composer = closedComposerState();
    this.composerTrigger = null;
    this.composerScreen?.destroy();
    this.composerScreen = null;
    this.photoUnsub?.();
    this.photoUnsub = null;
    this.railScreen?.destroy();
    this.railScreen = null;
    this.profileScreen?.destroy();
    this.profileScreen = null;
    this.profileState = null;
    this.storyScreen?.destroy();
    this.storyScreen = null;
    this.onboardingScreen?.destroy();
    this.onboardingScreen = null;
    this.splashScreen?.destroy();
    this.splashScreen = null;
    this.shell?.destroy();
    this.shell = null;
    clearNode(this.root);
  }

  private mountShell(): void {
    if (this.shell) {
      this.shell.destroy();
      this.shell = null;
    }
    clearNode(this.root);
    this.shell = mountAppShell({
      onStories: () => this.navigateStories(),
      onCompose: (source) => this.openComposer(source),
      onProfile: () => this.openProfile(),
    });
    this.root.append(this.shell.element);
  }

  private showSplash(): void {
    this.teardownView();
    this.phase = 'splash';
    this.splashStartedAt = this.now();
    this.splashScreen = mountSplashScreen();
    this.root.append(this.splashScreen.element);
    this.splashScreen.update(restoringSplashState(this.splashStartedAt, this.now()));
    this.splashSlowTimer = setTimeout(() => {
      if (this.phase !== 'splash' || !this.splashScreen) return;
      this.splashScreen.update(restoringSplashState(this.splashStartedAt, this.now()));
    }, RESTORE_SLOW_AFTER_MS + 50);
  }

  private showOnboarding(state: OnboardingState): void {
    this.teardownView();
    this.releaseRuntime();
    this.phase = 'onboarding';
    this.onboardingState = state;
    this.onboardingScreen = mountOnboardingScreen({
      onHandleChange: (handle) => {
        this.setOnboardingState(onboardingHandleChanged(this.onboardingState, handle));
      },
      onSignIn: (handle) => {
        void this.submitSignIn(handle);
      },
    });
    this.root.append(this.onboardingScreen.element);
    this.onboardingScreen.update(state);
  }

  private setOnboardingState(state: OnboardingState): void {
    this.onboardingState = state;
    this.onboardingScreen?.update(state);
  }

  // -------------------------------------------------------------------------
  // Onboarding / sign-in
  // -------------------------------------------------------------------------

  private async submitSignIn(handle: string): Promise<void> {
    if (this.phase !== 'onboarding') return;
    let state = onboardingHandleChanged(this.onboardingState, handle);
    state = submitOnboardingSignIn(state);
    this.setOnboardingState(state);
    if (state.status !== 'pending') return;
    this.pendingHandle = state.handle;
    const pendingHandle = state.handle;
    try {
      const url = await this.options.auth.startSignIn(pendingHandle);
      if (this.phase !== 'onboarding') return;
      await this.options.openBrowser(url);
    } catch (error) {
      if (this.phase !== 'onboarding') return;
      const failure = classifySignInError(error, { online: !this.isOffline() });
      this.setOnboardingState(onboardingErrorState(pendingHandle, failure));
    }
  }

  // -------------------------------------------------------------------------
  // Stories rail
  // -------------------------------------------------------------------------

  private ensureRailScreen(): RailScreenHandle {
    if (this.railScreen) return this.railScreen;
    this.railScreen = mountRailScreen({
      photos: this.photos as PhotoUrlStore,
      avatars: this.avatars as PhotoUrlStore,
      onOpenStory: (repo, rkey) => this.openStory(repo, rkey),
      onRetry: () => {
        void this.refreshRail();
      },
    });
    return this.railScreen;
  }

  private renderRail(): void {
    if (!this.shell || !this.railState) return;
    const railScreen = this.ensureRailScreen();
    if (this.storyScreen) {
      this.photoUnsub?.();
      this.photoUnsub = null;
      this.storyScreen.destroy();
      this.storyScreen = null;
    }
    clearNode(this.shell.screen);
    this.shell.screen.append(railScreen.element);
    this.shell.setView('rail');
    railScreen.update(this.railState);
  }

  private async loadFeedInitial(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) return;
    const seq = ++this.feedSeq;
    const nowMs = this.now();
    this.railState = loadingRailState(nowMs);
    this.renderRail();
    try {
      const feed = await runtime.data.loadFeed(nowMs);
      if (seq !== this.feedSeq || this.runtime !== runtime) return;
      this.applyFeedResult(feed, nowMs);
    } catch {
      if (seq !== this.feedSeq || this.runtime !== runtime) return;
      this.railState = railErrorState(this.now());
      this.renderRail();
    }
  }

  private applyFeedResult(feed: Awaited<ReturnType<StoryRuntime['data']['loadFeed']>>, nowMs: number): void {
    if (!this.runtime) return;
    const state = buildStoriesRailState(feed, { now: nowMs, viewerDid: this.runtime.viewerDid });
    this.railState = state;
    this.photos?.retain(
      state.cards.flatMap((card) => card.stories.map((story) => ({ repo: card.repo, cid: story.image.cid }))),
    );
    if (this.phase === 'rail') this.renderRail();
  }

  private async refreshRail(): Promise<void> {
    if (!this.runtime || this.phase !== 'rail') return;
    const runtime = this.runtime;
    const seq = ++this.feedSeq;
    const nowMs = this.now();
    const previous = this.railState;
    if (previous && previous.status === 'ready' && previous.cards.length > 0) {
      this.railState = railRefreshing(previous, true);
      this.renderRail();
    } else {
      this.railState = loadingRailState(nowMs);
      this.renderRail();
    }
    try {
      const feed = await runtime.data.loadFeed(nowMs);
      if (seq !== this.feedSeq || this.runtime !== runtime || this.phase !== 'rail') return;
      this.applyFeedResult(feed, nowMs);
    } catch {
      if (seq !== this.feedSeq || this.runtime !== runtime || this.phase !== 'rail') return;
      if (previous && previous.status === 'ready' && previous.cards.length > 0) {
        this.railState = railRefreshFailed(railRefreshing(previous, false));
      } else {
        this.railState = railErrorState(this.now());
      }
      this.renderRail();
    }
  }

  private navigateStories(): void {
    if (this.phase === 'composer' || this.phase === 'splash' || this.phase === 'onboarding') return;
    if (this.phase === 'story') this.closeStory();
    else if (this.phase === 'profile') this.closeProfile();
  }

  // -------------------------------------------------------------------------
  // Profile hub (D38 slice F)
  // -------------------------------------------------------------------------

  private openProfile(): void {
    if (this.phase !== 'rail' || !this.runtime || !this.shell) return;
    const runtime = this.runtime;
    this.phase = 'profile';
    this.profileSeq += 1;
    this.profileState = initialProfileState({
      viewerDid: runtime.viewerDid,
      ...this.ownProfile,
      now: this.now(),
    });
    clearNode(this.shell.screen);
    this.profileScreen = mountProfileScreen({
      avatars: this.avatars as PhotoUrlStore,
      onRetry: () => {
        void this.loadProfile();
      },
      onAddFriendInput: (value) => this.onAddFriendInput(value),
      onSubmitAddFriend: () => {
        void this.submitAddFriend();
      },
      onAcceptInvite: (key) => {
        void this.runInviteAction(key, 'accept');
      },
      onDeclineInvite: (key) => {
        void this.runInviteAction(key, 'decline');
      },
      onCancelInvite: (key) => {
        void this.runInviteAction(key, 'cancel');
      },
      onRequestUnfriend: (did) => this.onRequestUnfriend(did),
      onConfirmUnfriend: () => {
        void this.onConfirmUnfriend();
      },
      onCancelUnfriend: () => this.onCancelUnfriend(),
      onRequestSignOut: () => this.onRequestSignOut(),
      onConfirmSignOut: () => {
        void this.confirmSignOut();
      },
      onCancelSignOut: () => this.onCancelSignOut(),
    });
    this.shell.screen.append(this.profileScreen.element);
    this.shell.setView('profile');
    this.renderProfile();
    // Reconcile own friend changes opportunistically; never block the render.
    void runtime.friendsService.reconcileOwnFriendChanges(runtime.viewerDid).catch(() => {
      // best effort; the friends read below also reconciles
    });
    void this.loadProfile();
  }

  private closeProfile(): void {
    if (this.phase !== 'profile' || !this.shell) return;
    this.phase = 'rail';
    this.profileSeq += 1;
    this.profileScreen?.destroy();
    this.profileScreen = null;
    this.profileState = null;
    clearNode(this.shell.screen);
    if (this.railState) this.renderRail();
  }

  private renderProfile(): void {
    if (this.profileState && this.profileScreen) this.profileScreen.update(this.profileState);
  }

  private async refreshProfile(): Promise<void> {
    if (this.phase !== 'profile' || !this.runtime || !this.profileState) return;
    await this.loadProfile();
  }

  private async loadOwnIdentity(
    runtime: StoryRuntime,
  ): Promise<ProfileIdentityFields> {
    const did = runtime.viewerDid;
    const [doc, profile] = await Promise.all([
      runtime.identity.resolveDidDocument(did).catch(() => null),
      runtime.identity.getPublicProfile(did).catch(() => null),
    ]);
    const fields: ProfileIdentityFields = {};
    if (doc && typeof doc.handle === 'string' && doc.handle.length > 0) {
      fields.handle = doc.handle;
    }
    if (profile) {
      if (typeof profile.displayName === 'string' && profile.displayName.length > 0) {
        fields.displayName = profile.displayName;
      }
      if (typeof profile.avatarCid === 'string' && profile.avatarCid.length > 0) {
        fields.avatarCid = profile.avatarCid;
      }
    }
    return fields;
  }

  private async loadProfile(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime || this.phase !== 'profile' || !this.profileState) return;
    const seq = ++this.profileSeq;
    const previous = this.profileState;
    const nowMs = this.now();
    this.profileState =
      previous.status === 'ready'
        ? profileRefreshing(previous, true)
        : loadingProfileState(previous, nowMs);
    this.renderProfile();
    const identityPromise = this.loadOwnIdentity(runtime).catch(
      (): ProfileIdentityFields => ({}),
    );
    try {
      const friends = await runtime.friendsService.getFriendsState(runtime.viewerDid);
      const own = await identityPromise;
      if (
        seq !== this.profileSeq ||
        this.runtime !== runtime ||
        this.phase !== 'profile' ||
        !this.profileState
      ) {
        return;
      }
      if (own.displayName || own.handle || own.avatarCid) {
        this.ownProfile = { ...this.ownProfile, ...own };
      }
      this.profileState = profileLoaded(this.profileState, {
        ...this.ownProfile,
        friends,
        now: this.now(),
      });
      this.renderProfile();
    } catch (error) {
      const own = await identityPromise;
      if (
        seq !== this.profileSeq ||
        this.runtime !== runtime ||
        this.phase !== 'profile' ||
        !this.profileState
      ) {
        return;
      }
      if (own.displayName || own.handle || own.avatarCid) {
        this.ownProfile = { ...this.ownProfile, ...own };
        this.profileState = withProfileIdentity(this.profileState, this.ownProfile);
      }
      this.profileState = profileLoadFailed(this.profileState, error, {
        online: !this.isOffline(),
        now: this.now(),
      });
      this.renderProfile();
    }
  }

  private async reloadProfileFriends(runtime: StoryRuntime): Promise<void> {
    if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
    const seq = ++this.profileSeq;
    try {
      const friends = await runtime.friendsService.getFriendsState(runtime.viewerDid);
      if (
        seq !== this.profileSeq ||
        this.runtime !== runtime ||
        this.phase !== 'profile' ||
        !this.profileState
      ) {
        return;
      }
      this.profileState = profileFriendsUpdated(this.profileState, friends, this.now());
      this.renderProfile();
    } catch (error) {
      if (
        seq !== this.profileSeq ||
        this.runtime !== runtime ||
        this.phase !== 'profile' ||
        !this.profileState
      ) {
        return;
      }
      this.profileState = profileLoadFailed(this.profileState, error, {
        online: !this.isOffline(),
        now: this.now(),
      });
      this.renderProfile();
    }
  }

  private onAddFriendInput(value: string): void {
    if (!this.profileState || this.phase !== 'profile') return;
    const next = addFriendInputChanged(this.profileState.addFriend, value);
    if (next === this.profileState.addFriend) return;
    this.profileState = { ...this.profileState, addFriend: next };
    this.renderProfile();
  }

  private async submitAddFriend(): Promise<void> {
    const state = this.profileState;
    const runtime = this.runtime;
    if (!state || !runtime || this.phase !== 'profile') return;
    const next = submitAddFriend(state.addFriend, runtime.viewerDid);
    if (next === state.addFriend) return;
    this.profileState = { ...state, addFriend: next };
    this.renderProfile();
    const target = pendingAddFriendTarget(next);
    if (!target) return;
    try {
      const result = await runtime.friendsService.inviteFriend(runtime.viewerDid, target);
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        addFriend: addFriendSucceeded(this.profileState.addFriend, result),
      };
      this.renderProfile();
      await this.reloadProfileFriends(runtime);
    } catch (error) {
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        addFriend: addFriendFailed(this.profileState.addFriend, error, {
          online: !this.isOffline(),
        }),
      };
      this.renderProfile();
    }
  }

  private async runInviteAction(key: string, action: InvitePendingAction): Promise<void> {
    const state = this.profileState;
    const runtime = this.runtime;
    if (!state || !runtime || this.phase !== 'profile') return;
    const next = beginInviteAction(state.invites, key, action);
    if (next === state.invites) return;
    const incomingRow =
      action !== 'cancel'
        ? state.invites.incoming.find((row) => row.key === key)
        : undefined;
    const outgoingRow =
      action === 'cancel'
        ? state.invites.outgoing.find((row) => row.key === key)
        : undefined;
    if (action !== 'cancel' && !incomingRow) return;
    if (action === 'cancel' && !outgoingRow) return;
    this.profileState = { ...state, invites: next };
    this.renderProfile();
    try {
      if (action === 'accept' && incomingRow) {
        await runtime.friendsService.acceptInvite(
          runtime.viewerDid,
          incomingRow.did,
          incomingRow.id !== undefined ? { inviteId: incomingRow.id } : {},
        );
      } else if (action === 'decline' && incomingRow) {
        await runtime.friendsService.declineInvite(
          runtime.viewerDid,
          incomingRow.did,
          incomingRow.id,
        );
      } else if (outgoingRow) {
        await runtime.friendsService.cancelInvite(
          runtime.viewerDid,
          outgoingRow.did,
          outgoingRow.id,
        );
      }
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        invites: inviteActionSucceeded(this.profileState.invites, { action, key }),
      };
      this.renderProfile();
      await this.reloadProfileFriends(runtime);
    } catch (error) {
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        invites: inviteActionFailed(this.profileState.invites, error, {
          online: !this.isOffline(),
        }),
      };
      this.renderProfile();
    }
  }

  private onRequestUnfriend(did: string): void {
    if (!this.profileState || this.phase !== 'profile') return;
    const next = requestUnfriend(this.profileState.friends, did);
    if (next === this.profileState.friends) return;
    this.profileState = { ...this.profileState, friends: next };
    this.renderProfile();
  }

  private onCancelUnfriend(): void {
    if (!this.profileState || this.phase !== 'profile') return;
    const next = cancelUnfriend(this.profileState.friends);
    if (next === this.profileState.friends) return;
    this.profileState = { ...this.profileState, friends: next };
    this.renderProfile();
  }

  private async onConfirmUnfriend(): Promise<void> {
    const state = this.profileState;
    const runtime = this.runtime;
    if (!state || !runtime || this.phase !== 'profile') return;
    const next = beginUnfriend(state.friends);
    if (next === state.friends) return;
    const did = next.pendingUnfriendDid;
    if (!did) return;
    this.profileState = { ...state, friends: next };
    this.renderProfile();
    try {
      await runtime.friendsService.unfriend(runtime.viewerDid, did);
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        friends: unfriendSucceeded(this.profileState.friends, did),
      };
      this.renderProfile();
      await this.reloadProfileFriends(runtime);
    } catch (error) {
      if (this.runtime !== runtime || this.phase !== 'profile' || !this.profileState) return;
      this.profileState = {
        ...this.profileState,
        friends: unfriendFailed(this.profileState.friends, error, {
          online: !this.isOffline(),
        }),
      };
      this.renderProfile();
    }
  }

  private onRequestSignOut(): void {
    if (!this.profileState || this.phase !== 'profile') return;
    const next = requestSignOut(this.profileState.settings);
    if (next === this.profileState.settings) return;
    this.profileState = { ...this.profileState, settings: next };
    this.renderProfile();
  }

  private onCancelSignOut(): void {
    if (!this.profileState || this.phase !== 'profile') return;
    const next = cancelSignOut(this.profileState.settings);
    if (next === this.profileState.settings) return;
    this.profileState = { ...this.profileState, settings: next };
    this.renderProfile();
  }

  private async confirmSignOut(): Promise<void> {
    const state = this.profileState;
    if (!state || this.phase !== 'profile') return;
    const next = beginSignOut(state.settings);
    if (next === state.settings) return;
    this.profileState = { ...state, settings: next };
    this.renderProfile();
    try {
      await this.options.auth.signOut();
    } catch (error) {
      if (!this.profileState || this.phase !== 'profile') return;
      this.profileState = {
        ...this.profileState,
        settings: signOutFailed(this.profileState.settings, error, {
          online: !this.isOffline(),
        }),
      };
      this.renderProfile();
      return;
    }
    // Sign-out completed (revoke best effort + local wipe): always leave the
    // signed-in UI even if the member navigated away while it was pending.
    this.completeSignOut();
  }

  private completeSignOut(): void {
    this.teardownView();
    this.releaseRuntime();
    this.showOnboarding(signedOutOnboardingState(PROFILE_SETTINGS_COPY.signedOutNotice));
  }

  // -------------------------------------------------------------------------
  // Composer (D35/D32)
  // -------------------------------------------------------------------------

  private openComposer(source?: ComposerPickSource): void {
    if (this.phase !== 'rail' || !this.runtime || !this.shell) return;
    let state: ComposerState = openComposer(this.now());
    if (source === 'camera' || source === 'gallery') state = startPick(state, source);
    this.composer = state;
    this.composerTrigger = source ?? null;
    this.pickSeq += 1;
    this.composerSeq += 1;
    this.phase = 'composer';
    if (!this.composerScreen) {
      this.composerScreen = mountComposerScreen({
        onPick: (pickSource) => this.pickComposer(pickSource),
        onCaptionChange: (text) => this.onComposerCaptionChange(text),
        onPost: () => {
          void this.submitComposer();
        },
        onCancel: () => this.cancelComposer(),
      });
      this.shell.element.append(this.composerScreen.element);
    }
    this.updateComposerScreen();
    this.composerScreen.focus();
    if (state.status === 'picking') void this.runComposerPick(state.source);
  }

  private pickComposer(source: ComposerPickSource): void {
    if (this.phase !== 'composer') return;
    const next = startPick(this.composer, source);
    if (next === this.composer) return;
    this.composer = next;
    this.updateComposerScreen();
    if (next.status === 'picking') void this.runComposerPick(next.source);
  }

  private async runComposerPick(source: ComposerPickSource): Promise<void> {
    const seq = ++this.pickSeq;
    let picked;
    try {
      picked = await this.picker.pick(source);
    } catch (error) {
      if (seq !== this.pickSeq || this.phase !== 'composer') return;
      if (this.composer.status !== 'picking') return;
      const next = pickFailed(this.composer, error);
      this.composer = next;
      if (next.status === 'closed') this.finishComposerClose();
      else this.updateComposerScreen();
      return;
    }
    if (seq !== this.pickSeq || this.phase !== 'composer') return;
    if (this.composer.status !== 'picking') return;
    this.composer = pickSucceeded(this.composer, picked);
    this.updateComposerScreen();
  }

  private onComposerCaptionChange(text: string): void {
    if (this.phase !== 'composer') return;
    const next = captionDraftChanged(this.composer, text);
    if (next === this.composer) return;
    this.composer = next;
    this.updateComposerScreen();
  }

  private async submitComposer(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime || this.phase !== 'composer') return;
    const started = beginSubmit(this.composer, {
      now: this.now(),
      online: !this.isOffline(),
    });
    if (started === this.composer) return;
    this.composer = started;
    this.updateComposerScreen();
    if (started.status !== 'submitting' || !started.photo) return;
    const photo = started.photo;
    const caption = started.caption.trim();
    const submissionId = started.submissionId;
    const seq = ++this.composerSeq;
    try {
      const result = await runtime.createStory(
        {
          image: photo.bytes,
          mime: photo.mime,
          ...(caption.length > 0 ? { caption } : {}),
        },
        { submissionId, now: this.now() },
      );
      if (seq !== this.composerSeq || this.runtime !== runtime || this.phase !== 'composer') return;
      if (this.composer.status !== 'submitting') return;
      this.composer = submitSucceeded(this.composer, result, { now: this.now() });
      this.updateComposerScreen();
      const closed = closeComposer(this.composer);
      if (closed.status !== 'closed') return;
      this.composer = closed;
      this.finishComposerClose();
      void this.refreshRail();
    } catch {
      if (seq !== this.composerSeq || this.runtime !== runtime || this.phase !== 'composer') return;
      if (this.composer.status !== 'submitting') return;
      this.composer = submitFailed(this.composer, undefined, { online: !this.isOffline() });
      this.updateComposerScreen();
    }
  }

  private cancelComposer(): void {
    if (this.phase !== 'composer') return;
    const next = closeComposer(this.composer);
    if (next.status !== 'closed') return;
    this.composer = next;
    this.finishComposerClose();
  }

  private finishComposerClose(): void {
    const trigger = this.composerTrigger;
    this.pickSeq += 1;
    this.composerSeq += 1;
    this.composer = closedComposerState();
    this.composerTrigger = null;
    this.composerScreen?.destroy();
    this.composerScreen = null;
    if (this.phase === 'composer') this.phase = 'rail';
    this.shell?.focusComposerTrigger(trigger);
  }

  private updateComposerScreen(): void {
    this.composerScreen?.update(this.composer);
  }

  // -------------------------------------------------------------------------
  // Expanded story + comments sheet
  // -------------------------------------------------------------------------

  private openStory(repo: string, rkey: string): void {
    if (this.phase !== 'rail' || !this.runtime || !this.railState || !this.shell) return;
    const nowMs = this.now();
    this.storyTarget = { repo, rkey };
    this.commentsSeq += 1;
    this.commentsSheet = initialCommentsSheetState();
    this.storyView = selectStoryView(this.railState, this.storyTarget, {
      now: nowMs,
      photo: { status: 'loading' },
      commentsOpen: false,
    });
    this.phase = 'story';
    this.photoUnsub?.();
    this.photoUnsub = null;
    if (this.railScreen) {
      this.railScreen.destroy();
      this.railScreen = null;
    }
    if (this.storyScreen) {
      this.storyScreen.destroy();
      this.storyScreen = null;
    }
    clearNode(this.shell.screen);
    this.storyScreen = mountStoryScreen({
      avatars: this.avatars as PhotoUrlStore,
      onCloseStory: () => this.closeStory(),
      onOpenComments: () => this.openStoryComments(),
      onCloseComments: () => this.closeStoryComments(),
      onDraftChange: (text) => this.onDraftChange(text),
      onSendComment: () => {
        void this.sendComment();
      },
      onRetryComments: () => this.retryComments(),
    });
    this.shell.screen.append(this.storyScreen.element);
    this.shell.setView('story');
    this.subscribeStoryPhoto();
    this.updateStoryScreen();
  }

  private closeStory(): void {
    if (this.phase !== 'story' || !this.shell) return;
    this.phase = 'rail';
    this.commentsSeq += 1;
    this.commentsSheet = initialCommentsSheetState();
    this.storyTarget = null;
    this.storyView = { status: 'loading' };
    this.photoUnsub?.();
    this.photoUnsub = null;
    if (this.storyScreen) {
      this.storyScreen.destroy();
      this.storyScreen = null;
    }
    if (this.railState) {
      this.renderRail();
    }
  }

  private subscribeStoryPhoto(): void {
    this.photoUnsub?.();
    this.photoUnsub = null;
    if (this.phase !== 'story' || this.storyView.status !== 'ready' || !this.photos) return;
    const storyKey = this.storyView.story.key;
    const repo = this.storyView.story.repo;
    const cid = this.storyView.story.photo.cid;
    const store = this.photos;
    const apply = (): void => {
      if (this.phase !== 'story' || this.storyView.status !== 'ready') return;
      if (this.storyView.story.key !== storyKey) return;
      const state = store.peek(repo, cid);
      let photo: StoryPhotoState;
      if (state.status === 'ready' && state.url) photo = { status: 'ready', url: state.url };
      else if (state.status === 'error') photo = { status: 'error', message: STORY_VIEW_COPY.photoError };
      else photo = { status: 'loading' };
      this.storyView = withStoryPhoto(this.storyView, photo);
      this.updateStoryScreen();
    };
    this.photoUnsub = store.subscribe(apply);
    store.request(repo, cid);
    apply();
  }

  private updateStoryScreen(): void {
    this.storyScreen?.update(this.storyView, this.commentsSheet);
  }

  private openStoryComments(): void {
    if (this.phase !== 'story' || this.storyView.status !== 'ready') return;
    const storyKey = this.storyView.story.key;
    if (this.commentsSheet.open && this.commentsSheet.storyKey === storyKey) return;
    this.commentsSheet = openCommentsSheet(this.commentsSheet, storyKey);
    this.storyView = withStoryComments(this.storyView, {
      open: true,
      count: this.commentsSheet.count,
    });
    this.updateStoryScreen();
    void this.loadComments();
  }

  private closeStoryComments(): void {
    if (this.phase !== 'story' || !this.commentsSheet.open) return;
    this.commentsSeq += 1;
    this.commentsSheet = closeCommentsSheet(this.commentsSheet);
    this.storyView = withStoryComments(this.storyView, {
      open: false,
      count: this.commentsSheet.count,
    });
    this.updateStoryScreen();
  }

  private retryComments(): void {
    if (this.phase !== 'story' || !this.commentsSheet.open) return;
    this.commentsSheet = commentsRetry(this.commentsSheet);
    this.updateStoryScreen();
    void this.loadComments();
  }

  private storyRef(story: { uri: string; cid?: string }): StrongRef {
    return story.cid !== undefined ? { uri: story.uri, cid: story.cid } : { uri: story.uri };
  }

  private async loadComments(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime || this.phase !== 'story' || this.storyView.status !== 'ready') return;
    const view = this.storyView;
    const story = view.story;
    const storyKey = story.key;
    const seq = ++this.commentsSeq;
    const nowMs = this.now();
    try {
      const result = await runtime.data.loadComments(this.storyRef(story), nowMs);
      if (!this.isCurrentStory(runtime, storyKey, seq)) return;
      this.commentsSheet = commentsLoaded(this.commentsSheet, result.items, nowMs, {
        partialError: result.errors.length > 0,
        viewerDid: runtime.viewerDid,
      });
      this.storyView = withStoryComments(this.storyView, {
        open: this.commentsSheet.open,
        count: this.commentsSheet.count,
      });
      this.updateStoryScreen();
    } catch {
      if (!this.isCurrentStory(runtime, storyKey, seq)) return;
      this.commentsSheet = commentsLoadFailed(this.commentsSheet);
      this.updateStoryScreen();
    }
  }

  private isCurrentStory(runtime: StoryRuntime, storyKey: string, seq: number): boolean {
    return (
      this.runtime === runtime &&
      this.phase === 'story' &&
      seq === this.commentsSeq &&
      this.storyView.status === 'ready' &&
      this.storyView.story.key === storyKey
    );
  }

  private onDraftChange(text: string): void {
    if (this.phase !== 'story' || !this.commentsSheet.open) return;
    this.commentsSheet = commentDraftChanged(this.commentsSheet, text);
    this.updateStoryScreen();
  }

  private async sendComment(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime || this.phase !== 'story' || this.storyView.status !== 'ready') return;
    const next = beginCommentPost(this.commentsSheet);
    if (next === this.commentsSheet) return;
    this.commentsSheet = next;
    this.storyView = withStoryComments(this.storyView, {
      open: this.commentsSheet.open,
      count: this.commentsSheet.count,
    });
    this.updateStoryScreen();
    const story = this.storyView.status === 'ready' ? this.storyView.story : null;
    if (!story) return;
    const storyKey = story.key;
    const text = next.draft.trim();
    const ref = this.storyRef(story);
    try {
      await runtime.data.postComment(ref, text, this.now());
    } catch (error) {
      if (this.runtime !== runtime || this.phase !== 'story') return;
      if (this.storyView.status !== 'ready' || this.storyView.story.key !== storyKey) return;
      this.commentsSheet = commentsPostFailed(this.commentsSheet, error, {
        online: !this.isOffline(),
      });
      this.updateStoryScreen();
      return;
    }
    if (this.runtime !== runtime || this.phase !== 'story') return;
    if (this.storyView.status !== 'ready' || this.storyView.story.key !== storyKey) return;
    this.commentsSheet = commentsPostSucceeded(this.commentsSheet);
    this.updateStoryScreen();
    const nowMs = this.now();
    const seq = ++this.commentsSeq;
    try {
      const result = await runtime.data.loadComments(ref, nowMs);
      if (!this.isCurrentStory(runtime, storyKey, seq)) return;
      this.commentsSheet = commentsLoaded(this.commentsSheet, result.items, nowMs, {
        partialError: result.errors.length > 0,
        viewerDid: runtime.viewerDid,
      });
      this.storyView = withStoryComments(this.storyView, {
        open: this.commentsSheet.open,
        count: this.commentsSheet.count,
      });
      this.updateStoryScreen();
    } catch {
      // the comment posted; keep the cleared draft and existing list
    }
  }

  private async refreshStoryOnResume(): Promise<void> {
    if (!this.runtime || this.phase !== 'story') return;
    const runtime = this.runtime;
    const seq = ++this.feedSeq;
    const nowMs = this.now();
    this.storyView = refreshStoryViewTime(this.storyView, nowMs);
    if (this.storyView.status !== 'ready') {
      this.commentsSeq += 1;
      this.commentsSheet = initialCommentsSheetState();
      this.updateStoryScreen();
      return;
    }
    try {
      const feed = await runtime.data.loadFeed(nowMs);
      if (seq !== this.feedSeq || this.runtime !== runtime || this.phase !== 'story') return;
      this.railState = buildStoriesRailState(feed, { now: nowMs, viewerDid: runtime.viewerDid });
      this.reapplyStoryFromRail(nowMs);
    } catch {
      if (seq !== this.feedSeq || this.runtime !== runtime || this.phase !== 'story') return;
      this.updateStoryScreen();
    }
  }

  private reapplyStoryFromRail(nowMs: number): void {
    if (!this.railState || this.phase !== 'story') return;
    const previous = this.storyView;
    const previousKey = previous.status === 'ready' ? previous.story.key : null;
    const previousPhoto: StoryPhotoState =
      previous.status === 'ready' ? previous.photo : { status: 'loading' };
    const next = selectStoryView(this.railState, this.storyTarget, {
      now: nowMs,
      photo: previousPhoto,
      commentsOpen: this.commentsSheet.open,
      commentCount: this.commentsSheet.count,
    });
    this.storyView = next;
    if (next.status !== 'ready' || (previousKey !== null && previousKey !== next.story.key)) {
      this.commentsSeq += 1;
      this.commentsSheet = initialCommentsSheetState();
      this.photoUnsub?.();
      this.photoUnsub = null;
      if (next.status === 'ready') this.subscribeStoryPhoto();
      this.updateStoryScreen();
      return;
    }
    this.subscribeStoryPhoto();
    this.updateStoryScreen();
    if (this.commentsSheet.open) void this.loadComments();
  }
}
