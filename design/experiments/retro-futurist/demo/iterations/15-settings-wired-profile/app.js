/* Standalone responsive Chatmo blueprints. UI actions emit wiring events; no network or production data is used. */
(() => {
  const root = document.documentElement;
  const storyPage = document.querySelector('#story-page');
  const messagesPage = document.querySelector('#messages-page');
  const profilePage = document.querySelector('#profile-page');
  const settingsPage = document.querySelector('#settings-page');
  const pages = [...document.querySelectorAll('.app-page')];
  const dockRow = document.querySelector('.dock-row');
  const profileChip = document.querySelector('.profile-chip');
  const settingsButton = document.querySelector('.settings-button');
  const settingsBackButton = document.querySelector('.settings-back-button');
  const settingsPaletteLabel = document.querySelector('#settings-palette-label');
  const motionSwitch = document.querySelector('.setting-switch');
  const skipLink = document.querySelector('#skip-link');
  const rail = document.querySelector('.story-rail');
  const stories = [...document.querySelectorAll('.story')];
  const dots = [...document.querySelectorAll('.indicator-dot')];
  const paletteButtons = [...document.querySelectorAll('.palette-button')];
  const activeHandle = document.querySelector('#active-handle');
  const activeComments = document.querySelector('#active-comments');
  const paletteFamily = document.querySelector('#palette-family');
  const paletteMode = document.querySelector('#palette-mode');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const previousButton = document.querySelector('.story-arrow--previous');
  const nextButton = document.querySelector('.story-arrow--next');
  const toast = document.querySelector('#blueprint-toast');
  const chooser = document.querySelector('#share-chooser');
  const dockCentre = document.querySelector('#dock-centre');
  const dockTabs = [...document.querySelectorAll('.dock-tab[data-route]')];
  const status = document.querySelector('#page-status');
  const statusPrimary = document.querySelector('#page-status-primary-text');
  const statusCount = document.querySelector('#page-status-count');
  const statusLabel = document.querySelector('#page-status-label');
  const messageUnreadCount = document.querySelector('#message-unread-count');
  const friendRail = document.querySelector('.friend-rail');
  const friendCards = [...document.querySelectorAll('.friend-card')];
  const unreadCount = friendCards.filter((card) => card.dataset.unread === 'true').length;

  const validPalettes = {
    'pearl-dark': ['Pearl-nebula', 'dark', '#292333'],
    'pearl-light': ['Pearl-nebula', 'light', '#fff8ed'],
    'sunfade-dark': ['Sunfade', 'dark', '#24201f'],
    'sunfade-light': ['Sunfade', 'light', '#f7eddc'],
  };

  let currentView = 'stories';
  let activeIndex = 0;
  let activeFriendIndex = 0;
  let scrollFrame = 0;
  let friendScrollFrame = 0;
  let friendProgrammaticScroll = false;
  let friendSettleTimer = 0;
  let settlingScroll = false;
  let settleTimer = 0;
  let toastTimer = 0;

  function routeFor(view = currentView) {
    if (view === 'messages') return '/messages';
    if (view === 'profile') return '/profile';
    if (view === 'settings') return '/settings';
    return '/stories';
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
  }

  function emit(action, detail = {}, announce = '') {
    document.dispatchEvent(new CustomEvent('chatmo:blueprint-action', {
      bubbles: true,
      detail: { action, route: routeFor(), view: currentView, ...detail },
    }));
    if (announce) showToast(announce);
  }

  function closeShareChooser() {
    if (typeof chooser?.hidePopover === 'function' && chooser.matches(':popover-open')) chooser.hidePopover();
    if (chooser) chooser.dataset.open = 'false';
  }

  function setView(name, options = {}) {
    const { updateHistory = true, announce = false, focus = false } = options;
    const nextView = name === 'messages' || name === 'profile' || name === 'settings' ? name : 'stories';
    const nextRoute = routeFor(nextView);
    const previousView = currentView;
    currentView = nextView;
    root.dataset.blueprint = nextView;

    pages.forEach((page) => { page.hidden = page.dataset.view !== nextView; });
    dockRow.hidden = nextView === 'profile' || nextView === 'settings';
    profileChip.hidden = nextView === 'profile' || nextView === 'settings';
    settingsButton.hidden = nextView !== 'profile';
    settingsBackButton.hidden = nextView !== 'settings';
    dockTabs.forEach((tab) => {
      const isActive = tab.dataset.route === nextRoute;
      tab.classList.toggle('dock-tab--active', isActive);
      if (isActive) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });

    if (nextView === 'messages') {
      status.hidden = true;
      messageUnreadCount.textContent = String(unreadCount);
      dockCentre.dataset.centreMode = 'message';
      dockCentre.setAttribute('aria-label', 'New message');
      dockCentre.removeAttribute('aria-haspopup');
      dockCentre.removeAttribute('popovertarget');
      skipLink.href = '#messages-page';
      skipLink.textContent = 'Skip to messages';
      document.title = 'Chatmo — messages blueprint';
      closeShareChooser();
      requestAnimationFrame(() => {
        friendRail.scrollTop = Math.max(0, friendRail.scrollTop);
        updateActiveFriend(friendRail.scrollTop <= 1 ? 0 : nearestCenteredFriend());
      });
    } else if (nextView === 'profile') {
      status.hidden = true;
      skipLink.href = '#profile-page';
      skipLink.textContent = 'Skip to profile';
      document.title = 'Chatmo — profile blueprint';
      closeShareChooser();
      requestAnimationFrame(() => { profilePage.querySelector('.profile-stage').scrollTop = 0; });
    } else if (nextView === 'settings') {
      status.hidden = true;
      skipLink.href = '#settings-page';
      skipLink.textContent = 'Skip to settings';
      document.title = 'Chatmo — settings blueprint';
      closeShareChooser();
      requestAnimationFrame(() => { settingsPage.querySelector('.settings-stage').scrollTop = 0; });
    } else {
      status.hidden = false;
      status.setAttribute('aria-label', 'Story status');
      statusPrimary.textContent = 'unseen';
      statusCount.textContent = String(stories.length);
      statusLabel.textContent = 'stories';
      dockCentre.dataset.centreMode = 'story';
      dockCentre.setAttribute('aria-label', 'Share a story');
      dockCentre.setAttribute('aria-haspopup', 'dialog');
      dockCentre.setAttribute('popovertarget', 'share-chooser');
      skipLink.href = '#story-page';
      skipLink.textContent = 'Skip to stories';
      document.title = 'Chatmo — stories blueprint';
      requestAnimationFrame(() => goTo(activeIndex, { behavior: 'auto' }));
    }

    const nextHash = nextView === 'settings'
      ? '#settings'
      : nextView === 'profile'
        ? '#profile'
        : nextView === 'messages'
          ? '#messages'
          : '#stories';
    if (updateHistory) history.replaceState(null, '', nextHash);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    emit('nav.change', { route: nextRoute, from: previousView }, announce ? `${nextView} blueprint` : '');
    if (focus) {
      const focusTarget = nextView === 'settings'
        ? settingsPage
        : nextView === 'profile'
          ? profilePage
          : nextView === 'messages'
            ? messagesPage
            : storyPage;
      focusTarget.focus({ preventScroll: true });
    }
  }

  function applyPalette(name, persist = true) {
    if (!validPalettes[name]) return;
    const [family, mode, color] = validPalettes[name];
    root.dataset.palette = name;
    paletteFamily.textContent = family;
    paletteMode.textContent = mode;
    settingsPaletteLabel.textContent = `${family} · ${mode}`;
    themeColor.setAttribute('content', color);
    paletteButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.palette === name));
    });
    if (persist) {
      try { localStorage.setItem('chatmo-blueprint-palette', name); } catch (_) { /* private storage can reject writes */ }
    }
    emit('palette.change', { palette: name, family, mode });
  }

  function updateActive(index) {
    activeIndex = Math.max(0, Math.min(stories.length - 1, index));
    const story = stories[activeIndex];

    stories.forEach((item, storyIndex) => {
      if (storyIndex === activeIndex) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
    dots.forEach((dot, dotIndex) => {
      if (dotIndex === activeIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });

    activeHandle.textContent = story.dataset.handle;
    activeComments.textContent = `${story.dataset.comments} comments`;
    activeComments.href = `#${story.id}`;
    previousButton.disabled = activeIndex === 0;
    previousButton.setAttribute('aria-disabled', String(activeIndex === 0));
    nextButton.disabled = activeIndex === stories.length - 1;
    nextButton.setAttribute('aria-disabled', String(activeIndex === stories.length - 1));
  }

  function nearestCenteredStory() {
    const railCenter = rail.getBoundingClientRect().left + rail.clientWidth / 2;
    let nearest = 0;
    let distance = Infinity;
    stories.forEach((story, index) => {
      const rect = story.getBoundingClientRect();
      const nextDistance = Math.abs(rect.left + rect.width / 2 - railCenter);
      if (nextDistance < distance) {
        distance = nextDistance;
        nearest = index;
      }
    });
    return nearest;
  }

  function finishProgrammaticScroll() {
    settlingScroll = false;
    updateActive(nearestCenteredStory());
  }

  function goTo(index, options = {}) {
    const { announce = false, behavior } = options;
    const targetIndex = Math.max(0, Math.min(stories.length - 1, index));
    updateActive(targetIndex);
    if (storyPage.hidden) return;

    const targetStory = stories[targetIndex];
    const railRect = rail.getBoundingClientRect();
    const storyRect = targetStory.getBoundingClientRect();
    const left = rail.scrollLeft + storyRect.left - railRect.left - (rail.clientWidth - storyRect.width) / 2;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollBehavior = behavior || (reducedMotion ? 'auto' : 'smooth');

    settlingScroll = true;
    rail.scrollTo({ left, behavior: scrollBehavior });
    clearTimeout(settleTimer);
    settleTimer = setTimeout(finishProgrammaticScroll, scrollBehavior === 'auto' ? 0 : 420);

    emit('stories.select', {
      storyId: targetStory.id,
      index: targetIndex,
      author: targetStory.dataset.author,
      handle: targetStory.dataset.handle,
    }, announce ? `hook · stories.select · ${targetIndex + 1} / ${stories.length}` : '');
  }

  function nearestCenteredFriend() {
    const railRect = friendRail.getBoundingClientRect();
    const centre = railRect.top + railRect.height / 2;
    let nearest = 0;
    let distance = Infinity;
    friendCards.forEach((card, index) => {
      const rect = card.getBoundingClientRect();
      const nextDistance = Math.abs(rect.top + rect.height / 2 - centre);
      if (nextDistance < distance) {
        distance = nextDistance;
        nearest = index;
      }
    });
    return nearest;
  }

  function updateActiveFriend(index) {
    activeFriendIndex = Math.max(0, Math.min(friendCards.length - 1, index));
    friendCards.forEach((card, cardIndex) => {
      if (cardIndex === activeFriendIndex) card.dataset.snapActive = 'true';
      else delete card.dataset.snapActive;
    });
  }

  function goToFriend(index, behavior = 'smooth') {
    const targetIndex = Math.max(0, Math.min(friendCards.length - 1, index));
    const target = friendCards[targetIndex];
    const railRect = friendRail.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = friendRail.scrollTop + targetRect.top - railRect.top - (friendRail.clientHeight - targetRect.height) / 2;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollBehavior = reducedMotion ? 'auto' : behavior;
    updateActiveFriend(targetIndex);
    friendProgrammaticScroll = true;
    friendRail.scrollTo({ top, behavior: scrollBehavior });
    clearTimeout(friendSettleTimer);
    friendSettleTimer = setTimeout(() => { friendProgrammaticScroll = false; }, scrollBehavior === 'auto' ? 0 : 420);
    return target;
  }

  paletteButtons.forEach((button) => button.addEventListener('click', () => applyPalette(button.dataset.palette)));
  dots.forEach((dot, index) => dot.addEventListener('click', () => goTo(index)));

  rail.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    goTo(activeIndex + (event.key === 'ArrowLeft' ? -1 : 1));
  });

  rail.addEventListener('scroll', () => {
    if (settlingScroll) return;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => updateActive(nearestCenteredStory()));
  }, { passive: true });

  rail.addEventListener('scrollend', () => {
    if (!settlingScroll) return;
    clearTimeout(settleTimer);
    finishProgrammaticScroll();
  });

  friendRail.addEventListener('keydown', (event) => {
    const moves = {
      ArrowDown: activeFriendIndex + 1,
      ArrowUp: activeFriendIndex - 1,
      PageDown: activeFriendIndex + 2,
      PageUp: activeFriendIndex - 2,
      Home: 0,
      End: friendCards.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const target = goToFriend(moves[event.key], 'auto');
    target.focus({ preventScroll: true });
  });

  friendRail.addEventListener('scroll', () => {
    if (friendProgrammaticScroll) return;
    cancelAnimationFrame(friendScrollFrame);
    friendScrollFrame = requestAnimationFrame(() => {
      updateActiveFriend(friendRail.scrollTop <= 1 ? 0 : nearestCenteredFriend());
    });
  }, { passive: true });

  friendRail.addEventListener('scrollend', () => {
    friendProgrammaticScroll = false;
    clearTimeout(friendSettleTimer);
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-wire]') : null;
    if (!target) return;
    const action = target.dataset.wire;

    if (action === 'stories.previous') {
      goTo(activeIndex - 1);
    } else if (action === 'stories.next') {
      goTo(activeIndex + 1);
    } else if (action === 'stories.home' || action === 'nav.stories') {
      event.preventDefault();
      setView('stories', { announce: action === 'nav.stories' });
      requestAnimationFrame(() => goTo(0));
    } else if (action === 'nav.messages') {
      event.preventDefault();
      setView('messages', { announce: true });
      emit('nav.messages', { route: '/messages' });
    } else if (action === 'story.open') {
      event.preventDefault();
      const storyIndex = Number(target.dataset.storyIndex);
      goTo(storyIndex, { announce: true });
      emit('story.open', {
        storyId: target.id,
        author: target.dataset.author,
        handle: target.dataset.handle,
        title: target.dataset.title,
      }, `hook · story.open · ${target.dataset.author}`);
    } else if (action === 'story.comments') {
      event.preventDefault();
      const story = stories[activeIndex];
      emit('story.comments', {
        storyId: story.id,
        comments: Number(story.dataset.comments),
      }, `hook · story.comments · ${story.dataset.comments}`);
    } else if (action === 'profile.open') {
      setView('profile', { announce: true });
      emit('profile.open', { profileId: target.dataset.profileId }, 'hook · profile.open');
    } else if (action === 'settings.open') {
      setView('settings', { announce: true, focus: true });
      emit('settings.open', { targetRoute: target.dataset.route || '/settings' });
    } else if (action === 'settings.back') {
      setView('profile', { announce: true, focus: true });
      emit('settings.back', { targetRoute: target.dataset.route || '/profile' });
    } else if (action === 'settings.motion') {
      const enabled = target.getAttribute('aria-checked') !== 'true';
      target.setAttribute('aria-checked', String(enabled));
      root.dataset.reducedMotion = String(!enabled);
      emit('settings.motion', { gentleMotion: enabled }, enabled ? 'gentle motion on' : 'gentle motion off');
    } else if (action === 'settings.sessions') {
      emit('settings.sessions', { targetRoute: '/settings/sessions', activeSessions: 1 }, 'hook · active sessions');
    } else if (action === 'settings.signout') {
      emit('settings.signout', { scope: 'current-session' }, 'hook · sign out');
    } else if (action === 'settings.about') {
      emit('settings.about', { version: 'v0.3' }, 'hook · about chatmo');
    } else if (action === 'profile.edit.identity') {
      emit('profile.edit.identity', { fields: ['displayName', 'bio', 'avatar'] }, 'hook · edit identity');
    } else if (action === 'profile.edit.home') {
      emit('profile.edit.home', { fields: ['headline', 'status', 'description', 'links', 'photos'] }, 'hook · edit home');
    } else if (action === 'profile.home.view') {
      emit('profile.home.view', { targetRoute: '/home/yuna.bsky.social' }, 'hook · view home');
    } else if (action === 'friends.actions') {
      emit('friends.actions', {
        items: ['add friend', 'invitations', 'manage friends'],
      }, 'hook · friends.actions');
    } else if (action === 'message.open') {
      event.preventDefault();
      friendCards.forEach((card) => card.removeAttribute('aria-current'));
      target.setAttribute('aria-current', 'true');
      activeFriendIndex = friendCards.indexOf(target);
      emit('message.open', {
        profileId: target.dataset.profileId,
        handle: target.dataset.handle,
        unread: target.dataset.unread === 'true',
        preview: target.querySelector('.friend-preview')?.textContent?.trim() ?? '',
      }, `hook · message.open · ${target.dataset.profileId}`);
    } else if (action === 'dock.centre') {
      if (currentView === 'messages') {
        emit('message.compose', { recipientCount: friendCards.length }, 'hook · message.compose');
      } else {
        emit('story.compose', { sources: ['camera', 'gallery'] });
      }
    }
  });

  chooser?.querySelectorAll('input[type="file"]').forEach((input) => {
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      emit('story.fileSelected', {
        source: input.dataset.source,
        fileName: file.name,
        mimeType: file.type,
        size: file.size,
      }, `${file.name} · ready for composer wiring`);
      closeShareChooser();
    });
  });

  dockCentre?.addEventListener('click', () => {
    if (currentView !== 'stories') return;
    if (typeof chooser?.showPopover === 'function') return;
    chooser?.setAttribute('data-open', chooser?.dataset.open === 'true' ? 'false' : 'true');
  });

  document.addEventListener('click', (event) => {
    if (!chooser?.hasAttribute('data-open') || chooser.dataset.open !== 'true') return;
    if (chooser.contains(event.target) || dockCentre.contains(event.target)) return;
    chooser.dataset.open = 'false';
  });

  window.addEventListener('hashchange', () => {
    if (location.hash === '#messages' || location.hash === '#messages-page') setView('messages', { updateHistory: false });
    else if (location.hash === '#profile' || location.hash === '#profile-page') setView('profile', { updateHistory: false });
    else if (location.hash === '#settings' || location.hash === '#settings-page') setView('settings', { updateHistory: false });
    else if (location.hash === '#stories' || location.hash === '#story-page') setView('stories', { updateHistory: false });
  });

  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (currentView === 'stories') goTo(activeIndex, { behavior: 'auto' });
      else if (currentView === 'messages') updateActiveFriend(nearestCenteredFriend());
    });
  }, { passive: true });

  let savedPalette = '';
  try { savedPalette = localStorage.getItem('chatmo-blueprint-palette') || ''; } catch (_) { /* storage is optional */ }
  applyPalette(validPalettes[savedPalette] ? savedPalette : 'pearl-dark', false);
  const gentleMotion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  motionSwitch.setAttribute('aria-checked', String(gentleMotion));
  root.dataset.reducedMotion = String(!gentleMotion);
  updateActive(0);
  updateActiveFriend(0);
  const initialView = location.hash === '#settings' || location.hash === '#settings-page'
    ? 'settings'
    : location.hash === '#profile' || location.hash === '#profile-page'
      ? 'profile'
      : location.hash === '#messages' || location.hash === '#messages-page'
        ? 'messages'
        : 'stories';
  setView(initialView, { updateHistory: false });

  window.ChatmoBlueprint = Object.freeze({
    emit,
    goTo,
    goToFriend,
    setView,
    setPalette: applyPalette,
    getActiveStory() {
      const story = stories[activeIndex];
      return story ? {
        id: story.id,
        index: activeIndex,
        author: story.dataset.author,
        handle: story.dataset.handle,
        title: story.dataset.title,
      } : null;
    },
    getActiveFriend() {
      const card = friendCards[activeFriendIndex];
      return card ? {
        profileId: card.dataset.profileId,
        handle: card.dataset.handle,
        unread: card.dataset.unread === 'true',
      } : null;
    },
  });
})();
