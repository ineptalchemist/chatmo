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
  const storyViewer = document.querySelector('#story-viewer');
  const expandedCard = document.querySelector('#expanded-story-card');
  const expandedScene = document.querySelector('#expanded-story-scene');
  const expandedTime = document.querySelector('#expanded-story-time');
  const expandedAvatar = document.querySelector('#expanded-story-avatar');
  const expandedTitle = document.querySelector('#expanded-story-title');
  const expandedHandle = document.querySelector('#expanded-story-handle');
  const expandedCaption = document.querySelector('#expanded-story-caption');
  const expandedComments = document.querySelector('#expanded-story-comments');
  const expandedPosition = document.querySelector('#expanded-story-position');
  const expandedDots = [...document.querySelectorAll('.story-viewer__dot')];
  const viewerPrevious = storyViewer.querySelector('.story-viewer__arrow--previous');
  const viewerNext = storyViewer.querySelector('.story-viewer__arrow--next');
  const viewerClose = storyViewer.querySelector('[data-viewer-close]');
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
  let expandedIndex = 0;
  let viewerClosing = false;
  let storyViewerOpener = null;
  let viewerAnimation = null;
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
    const commentCount = Number(story.dataset.comments);
    activeComments.textContent = `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`;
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
    const reducedMotion = motionIsReduced();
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

  function motionIsReduced() {
    return root.dataset.reducedMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function populateExpandedStory(index) {
    expandedIndex = Math.max(0, Math.min(stories.length - 1, index));
    const story = stories[expandedIndex];
    const scene = story.querySelector('.scene');
    const commentCount = Number(story.dataset.comments);
    expandedScene.replaceChildren();
    if (scene) expandedScene.append(scene.cloneNode(true));
    expandedTime.textContent = story.querySelector('.time-pill')?.textContent?.trim() || '';
    expandedAvatar.textContent = story.querySelector('.avatar')?.textContent?.trim() || story.dataset.author?.slice(0, 1).toUpperCase() || '';
    expandedTitle.textContent = story.dataset.author || '';
    expandedHandle.textContent = story.dataset.handle || '';
    expandedCaption.textContent = story.dataset.title || '';
    expandedComments.textContent = `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`;
    expandedPosition.textContent = `${expandedIndex + 1} / ${stories.length}`;
    expandedCard.dataset.storyId = story.id;
    expandedCard.setAttribute('aria-label', `Expanded story ${expandedIndex + 1} of ${stories.length}: ${story.dataset.title} by ${story.dataset.author}`);
    viewerPrevious.disabled = expandedIndex === 0;
    viewerPrevious.setAttribute('aria-disabled', String(expandedIndex === 0));
    viewerNext.disabled = expandedIndex === stories.length - 1;
    viewerNext.setAttribute('aria-disabled', String(expandedIndex === stories.length - 1));
    expandedDots.forEach((dot, dotIndex) => {
      if (dotIndex === expandedIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function cancelViewerAnimation() {
    if (!viewerAnimation) return;
    viewerAnimation.cancel();
    viewerAnimation = null;
  }

  function playViewerAnimation(keyframes, options) {
    if (motionIsReduced() || typeof expandedCard.animate !== 'function') return null;
    cancelViewerAnimation();
    const animation = expandedCard.animate(keyframes, options);
    viewerAnimation = animation;
    animation.finished.then(() => {
      if (viewerAnimation === animation) viewerAnimation = null;
    }, () => {
      if (viewerAnimation === animation) viewerAnimation = null;
    });
    return animation;
  }

  function transformBetweenRects(fromRect, baseRect) {
    const fromCentreX = fromRect.left + fromRect.width / 2;
    const fromCentreY = fromRect.top + fromRect.height / 2;
    const baseCentreX = baseRect.left + baseRect.width / 2;
    const baseCentreY = baseRect.top + baseRect.height / 2;
    return `translate(${fromCentreX - baseCentreX}px, ${fromCentreY - baseCentreY}px) scale(${fromRect.width / baseRect.width}, ${fromRect.height / baseRect.height})`;
  }

  function animateExpandedFromSource(sourceRect) {
    if (motionIsReduced() || !sourceRect || typeof expandedCard.animate !== 'function') return null;
    const targetRect = expandedCard.getBoundingClientRect();
    if (!targetRect.width || !targetRect.height) return null;
    return playViewerAnimation([
      {
        transform: transformBetweenRects(sourceRect, targetRect),
        opacity: .88,
      },
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
    ], {
      duration: 520,
      easing: 'cubic-bezier(.2,.78,.24,1)',
    });
  }

  function animateExpandedContent(direction) {
    if (motionIsReduced() || typeof expandedCard.animate !== 'function') return null;
    return playViewerAnimation([
      { opacity: .26, transform: `translateX(${direction * 14}px) scale(.992)` },
      { opacity: 1, transform: 'translateX(0) scale(1)' },
    ], {
      duration: 240,
      easing: 'cubic-bezier(.2,.76,.24,1)',
    });
  }

  function openExpandedStory(index, source = stories[index]) {
    if (storyViewer.open || viewerClosing) return;
    const targetIndex = Math.max(0, Math.min(stories.length - 1, index));
    const target = stories[targetIndex];
    const sourceRect = target.getBoundingClientRect();
    storyViewerOpener = source || target;
    populateExpandedStory(targetIndex);
    updateActive(targetIndex);
    document.body.classList.add('story-viewer-open');
    closeShareChooser();
    if (typeof storyViewer.showModal === 'function') storyViewer.showModal();
    else storyViewer.setAttribute('open', '');
    viewerClose.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (storyViewer.open && !viewerClosing) animateExpandedFromSource(sourceRect);
    });
    emit('story.open', {
      storyId: target.id,
      index: targetIndex,
      author: target.dataset.author,
      handle: target.dataset.handle,
      title: target.dataset.title,
    });
    emit('story.expand', {
      storyId: target.id,
      index: targetIndex,
      author: target.dataset.author,
      handle: target.dataset.handle,
    });
  }

  function goToExpandedStory(index, action = 'story.expand.select') {
    if (!storyViewer.open || viewerClosing) return;
    const targetIndex = Math.max(0, Math.min(stories.length - 1, index));
    if (targetIndex === expandedIndex) return;
    const direction = targetIndex > expandedIndex ? 1 : -1;
    const target = stories[targetIndex];
    populateExpandedStory(targetIndex);
    storyViewerOpener = target;
    updateActive(targetIndex);
    goTo(targetIndex, { behavior: 'auto' });
    animateExpandedContent(direction);
    emit(action, {
      storyId: target.id,
      index: targetIndex,
      author: target.dataset.author,
      handle: target.dataset.handle,
      direction,
    });
  }

  async function closeExpandedStory({ returnFocus = true } = {}) {
    if (!storyViewer.open || viewerClosing) return;
    viewerClosing = true;
    storyViewer.classList.add('is-closing');
    const target = stories[expandedIndex];
    goTo(expandedIndex, { behavior: 'auto' });
    await nextFrame();

    const startRect = expandedCard.getBoundingClientRect();
    const startOpacity = Number.parseFloat(getComputedStyle(expandedCard).opacity) || 1;
    cancelViewerAnimation();
    const baseRect = expandedCard.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    let animation = null;

    if (!storyPage.hidden && !motionIsReduced() && targetRect.width && baseRect.width && typeof expandedCard.animate === 'function') {
      animation = playViewerAnimation([
        {
          transform: transformBetweenRects(startRect, baseRect),
          opacity: startOpacity,
        },
        {
          transform: transformBetweenRects(targetRect, baseRect),
          opacity: .82,
        },
      ], {
        duration: 300,
        easing: 'cubic-bezier(.4,0,.25,1)',
        fill: 'forwards',
      });
      if (animation) {
        try { await animation.finished; } catch (_) { /* an external close or reduced-motion change can interrupt it */ }
      }
    }

    animation?.cancel();
    cancelViewerAnimation();
    if (typeof storyViewer.close === 'function') storyViewer.close();
    else storyViewer.removeAttribute('open');
    document.body.classList.remove('story-viewer-open');
    storyViewer.classList.remove('is-closing');
    viewerClosing = false;
    const focusTarget = storyViewerOpener || target;
    if (returnFocus) focusTarget.focus({ preventScroll: true });
    emit('story.collapse', { storyId: target.id, index: expandedIndex });
    storyViewerOpener = null;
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
    const reducedMotion = motionIsReduced();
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

  viewerClose.addEventListener('click', () => { void closeExpandedStory(); });
  viewerPrevious.addEventListener('click', () => goToExpandedStory(expandedIndex - 1, 'story.expand.previous'));
  viewerNext.addEventListener('click', () => goToExpandedStory(expandedIndex + 1, 'story.expand.next'));
  expandedDots.forEach((dot, index) => dot.addEventListener('click', () => goToExpandedStory(index)));

  storyViewer.addEventListener('cancel', (event) => {
    event.preventDefault();
    void closeExpandedStory();
  });

  storyViewer.addEventListener('keydown', (event) => {
    const targetIndex = event.key === 'ArrowLeft'
      ? expandedIndex - 1
      : event.key === 'ArrowRight'
        ? expandedIndex + 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? stories.length - 1
            : null;
    if (targetIndex === null) return;
    event.preventDefault();
    goToExpandedStory(targetIndex);
  });

  storyViewer.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('.story-viewer__card, .story-viewer__header, .story-viewer__footer, button')) return;
    void closeExpandedStory();
  });

  storyViewer.addEventListener('close', () => {
    cancelViewerAnimation();
    document.body.classList.remove('story-viewer-open');
    storyViewer.classList.remove('is-closing');
  });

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
      openExpandedStory(Number(target.dataset.storyIndex), target);
    } else if (action === 'story.comments') {
      event.preventDefault();
      const story = storyViewer.open ? stories[expandedIndex] : stories[activeIndex];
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
    openStory: openExpandedStory,
    closeStory: closeExpandedStory,
    selectExpandedStory: goToExpandedStory,
    setView,
    setPalette: applyPalette,
    getExpandedStory() {
      if (!storyViewer.open) return null;
      const story = stories[expandedIndex];
      return story ? {
        id: story.id,
        index: expandedIndex,
        author: story.dataset.author,
        handle: story.dataset.handle,
        title: story.dataset.title,
      } : null;
    },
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
