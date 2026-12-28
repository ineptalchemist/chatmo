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
  const expandedDeck = document.querySelector('#expanded-story-deck');
  const expandedCard = document.querySelector('#expanded-story-card');
  const expandedScene = document.querySelector('#expanded-story-scene');
  const expandedChat = document.querySelector('#expanded-story-chat');
  const expandedChatHeading = document.querySelector('#expanded-chat-heading');
  const expandedChatAuthor = document.querySelector('#expanded-chat-author');
  const expandedChatList = document.querySelector('#expanded-story-chat-list');
  const expandedChatForm = document.querySelector('#expanded-story-chat-form');
  const expandedChatInput = document.querySelector('#expanded-story-reply');
  const expandedChatClose = storyViewer.querySelector('.story-viewer__chat-close');
  const expandedChatHint = storyViewer.querySelector('.story-viewer__chat-hint');
  const expandedChatHintLabel = document.querySelector('#expanded-chat-hint-label');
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
  const commentSeeds = [
    ['yuna', 'Y', '2m', 'this light feels so soft'],
    ['kit', 'K', '5m', 'wish I was on this walk too'],
    ['noor', 'N', '9m', 'saved this little feeling'],
    ['sol', 'S', '14m', 'the colors in this one'],
    ['ren', 'R', '18m', 'same place tomorrow?'],
    ['aya', 'A', '23m', 'more of this, please'],
    ['leo', 'L', '31m', 'that tiny detail is perfect'],
    ['maya', 'M', '42m', 'keeping this one close'],
  ];

  let currentView = 'stories';
  let activeIndex = 0;
  let expandedIndex = 0;
  let viewerClosing = false;
  let viewerChatOpen = false;
  let viewerGesture = null;
  let viewerGestureSettleFrame = 0;
  let viewerWheel = null;
  let viewerWheelSettleTimer = 0;
  let viewerWheelLockUntil = 0;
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
    if (storyViewer?.open) closeExpandedStoryImmediate();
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

  function populateExpandedChat(story) {
    const commentCount = Number(story.dataset.comments);
    const countLabel = `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`;
    expandedChatHeading.textContent = countLabel;
    expandedChatAuthor.textContent = story.dataset.author;
    expandedChatHintLabel.textContent = 'scroll or swipe for chat';
    expandedChatInput.placeholder = `reply to ${story.dataset.author}…`;
    expandedChatInput.setAttribute('aria-label', `Reply to ${story.dataset.author}'s story`);

    const availableSeeds = commentSeeds.filter(([name]) => name !== story.dataset.author);
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < commentCount; index += 1) {
      const [name, initial, time, text] = availableSeeds[(expandedIndex + index) % availableSeeds.length];
      const item = document.createElement('li');
      item.className = 'story-viewer__chat-item';

      const avatar = document.createElement('span');
      avatar.className = 'story-viewer__chat-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = initial;

      const copy = document.createElement('div');
      copy.className = 'story-viewer__chat-item-copy';
      const head = document.createElement('div');
      head.className = 'story-viewer__chat-item-head';
      const author = document.createElement('strong');
      author.textContent = name;
      const timestamp = document.createElement('time');
      timestamp.dateTime = `PT${Number.parseInt(time, 10)}M`;
      timestamp.textContent = time;
      const message = document.createElement('p');
      message.textContent = text;
      head.append(author, timestamp);
      copy.append(head, message);
      item.append(avatar, copy);
      fragment.append(item);
    }
    expandedChatList.replaceChildren(fragment);
    requestAnimationFrame(() => { expandedChatList.scrollTop = expandedChatList.scrollHeight; });
  }

  function setStoryChatOpen(open, options = {}) {
    const { focus = false, emitChange = true, immediate = false, source = 'control' } = options;
    const nextOpen = Boolean(open);
    const changed = viewerChatOpen !== nextOpen;
    viewerChatOpen = nextOpen;
    expandedDeck.classList.toggle('is-chat-immediate', immediate);
    expandedDeck.dataset.chatOpen = String(nextOpen);
    expandedChat.inert = !nextOpen;
    expandedChat.setAttribute('aria-hidden', String(!nextOpen));
    expandedComments.setAttribute('aria-expanded', String(nextOpen));
    expandedChatHint.setAttribute('aria-expanded', String(nextOpen));

    if (focus) {
      requestAnimationFrame(() => {
        const focusTarget = nextOpen ? expandedChatClose : expandedComments;
        focusTarget.focus({ preventScroll: true });
      });
    }
    if (changed && emitChange && storyViewer.open) {
      const story = stories[expandedIndex];
      emit(nextOpen ? 'story.chat.open' : 'story.chat.close', {
        storyId: story.id,
        index: expandedIndex,
        comments: Number(story.dataset.comments),
        source,
      });
    }
    if (immediate) requestAnimationFrame(() => expandedDeck.classList.remove('is-chat-immediate'));
  }

  function populateExpandedStory(index) {
    expandedIndex = Math.max(0, Math.min(stories.length - 1, index));
    setStoryChatOpen(false, { emitChange: false, immediate: true });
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
    populateExpandedChat(story);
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
    if (motionIsReduced() || typeof expandedDeck.animate !== 'function') return null;
    cancelViewerAnimation();
    const animation = expandedDeck.animate(keyframes, options);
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
    if (motionIsReduced() || !sourceRect || typeof expandedDeck.animate !== 'function') return null;
    const targetRect = expandedDeck.getBoundingClientRect();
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
    if (motionIsReduced() || typeof expandedDeck.animate !== 'function') return null;
    return playViewerAnimation([
      { opacity: .26, transform: `translateX(${direction * 14}px) scale(.992)` },
      { opacity: 1, transform: 'translateX(0) scale(1)' },
    ], {
      duration: 240,
      easing: 'cubic-bezier(.2,.76,.24,1)',
    });
  }

  function cancelViewerWheel() {
    clearTimeout(viewerWheelSettleTimer);
    viewerWheelSettleTimer = 0;
    viewerWheel = null;
    viewerWheelLockUntil = 0;
  }

  function handleViewerWheel(event) {
    if (!storyViewer.open || viewerClosing || viewerGesture) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('input, textarea')) return;

    const unit = event.deltaMode === 1
      ? 16
      : event.deltaMode === 2
        ? expandedDeck.getBoundingClientRect().height
        : 1;
    let deltaX = event.deltaX * unit;
    let deltaY = event.deltaY * unit;
    if (event.shiftKey && Math.abs(deltaX) < Math.abs(deltaY)) {
      deltaX = deltaY;
      deltaY = 0;
    }
    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < .1) return;

    const now = performance.now();
    if (now < viewerWheelLockUntil) {
      event.preventDefault();
      viewerWheelLockUntil = Math.max(viewerWheelLockUntil, now + 140);
      return;
    }
    if (viewerAnimation) return;

    if (!viewerWheel || now - viewerWheel.lastAt > 180) {
      viewerWheel = { x: 0, y: 0, axis: null, lastAt: now };
    }
    viewerWheel.x += deltaX;
    viewerWheel.y += deltaY;
    viewerWheel.lastAt = now;

    if (!viewerWheel.axis && Math.max(Math.abs(viewerWheel.x), Math.abs(viewerWheel.y)) > 8) {
      viewerWheel.axis = Math.abs(viewerWheel.x) > Math.abs(viewerWheel.y) * 1.08 ? 'x' : 'y';
    }
    if (!viewerWheel.axis) {
      clearTimeout(viewerWheelSettleTimer);
      viewerWheelSettleTimer = setTimeout(cancelViewerWheel, 180);
      return;
    }

    const axis = viewerWheel.axis;
    const value = viewerWheel[axis];
    const direction = value > 0 ? 1 : -1;
    const canChange = axis === 'x'
      ? expandedIndex + direction >= 0 && expandedIndex + direction < stories.length
      : direction > 0 ? !viewerChatOpen : viewerChatOpen;
    if (!canChange) {
      cancelViewerWheel();
      return;
    }

    event.preventDefault();
    const threshold = axis === 'x' ? 48 : 44;
    if (Math.abs(value) < threshold) {
      clearTimeout(viewerWheelSettleTimer);
      viewerWheelSettleTimer = setTimeout(cancelViewerWheel, 180);
      return;
    }

    clearTimeout(viewerWheelSettleTimer);
    viewerWheelSettleTimer = 0;
    viewerWheel = null;
    viewerWheelLockUntil = now + 350;
    if (axis === 'x') {
      goToExpandedStory(expandedIndex + direction, 'story.expand.wheel');
    } else {
      setStoryChatOpen(direction > 0, { source: 'wheel' });
    }
  }

  function settleViewerGesture() {
    cancelAnimationFrame(viewerGestureSettleFrame);
    viewerGestureSettleFrame = requestAnimationFrame(() => {
      expandedDeck.style.removeProperty('--viewer-drag-x');
      expandedDeck.style.removeProperty('--viewer-chat-y');
      expandedDeck.classList.remove('is-gesturing');
      viewerGestureSettleFrame = 0;
    });
  }

  function cancelViewerGesture() {
    cancelViewerWheel();
    cancelAnimationFrame(viewerGestureSettleFrame);
    viewerGestureSettleFrame = 0;
    if (viewerGesture?.pointerId != null && expandedCard.hasPointerCapture(viewerGesture.pointerId)) {
      expandedCard.releasePointerCapture(viewerGesture.pointerId);
    }
    viewerGesture = null;
    expandedDeck.style.removeProperty('--viewer-drag-x');
    expandedDeck.style.removeProperty('--viewer-chat-y');
    expandedDeck.classList.remove('is-gesturing');
  }

  function viewerChatRevealRatio() {
    const raw = getComputedStyle(expandedDeck).getPropertyValue('--viewer-chat-reveal').trim();
    if (!raw) return .42;
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value) || value <= 0) return .42;
    return raw.endsWith('%') ? value / 100 : value;
  }

  function beginViewerGesture(event) {
    if (!storyViewer.open || viewerClosing || viewerGesture || !event.isPrimary) return;
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    const interactive = event.target instanceof Element && event.target.closest('button, a, input, form');
    if (interactive) return;
    cancelViewerWheel();
    cancelAnimationFrame(viewerGestureSettleFrame);
    viewerGestureSettleFrame = 0;
    cancelViewerAnimation();
    expandedCard.getAnimations().forEach((animation) => animation.cancel());

    const width = expandedDeck.getBoundingClientRect().width;
    const height = expandedDeck.getBoundingClientRect().height;
    const reveal = height * viewerChatRevealRatio();
    viewerGesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      axis: null,
      dx: 0,
      dy: 0,
      width,
      height,
      reveal,
      baseY: viewerChatOpen ? -reveal : 0,
      chatWasOpen: viewerChatOpen,
    };
    expandedCard.setPointerCapture(event.pointerId);
    expandedDeck.classList.add('is-gesturing');
  }

  function moveViewerGesture(event) {
    if (!viewerGesture || event.pointerId !== viewerGesture.pointerId) return;
    const dx = event.clientX - viewerGesture.startX;
    const dy = event.clientY - viewerGesture.startY;
    viewerGesture.dx = dx;
    viewerGesture.dy = dy;

    if (!viewerGesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      viewerGesture.axis = Math.abs(dx) > Math.abs(dy) * 1.08 ? 'x' : 'y';
    }
    if (!viewerGesture.axis) return;
    event.preventDefault();

    if (viewerGesture.axis === 'x') {
      const direction = dx < 0 ? 1 : -1;
      const targetIndex = expandedIndex + direction;
      const atEdge = targetIndex < 0 || targetIndex >= stories.length;
      const resistance = atEdge ? .2 : .92;
      const visualX = Math.max(-viewerGesture.width * .58, Math.min(viewerGesture.width * .58, dx * resistance));
      expandedDeck.style.setProperty('--viewer-drag-x', `${visualX}px`);
      expandedDeck.style.setProperty('--viewer-chat-y', `${viewerGesture.baseY}px`);
      return;
    }

    const visualY = Math.max(-viewerGesture.reveal, Math.min(0, viewerGesture.baseY + dy));
    expandedDeck.style.setProperty('--viewer-drag-x', '0px');
    expandedDeck.style.setProperty('--viewer-chat-y', `${visualY}px`);
  }

  async function commitViewerSwipe(direction) {
    if (!viewerGesture || viewerClosing) return;
    const gesture = viewerGesture;
    const targetIndex = expandedIndex + direction;
    if (targetIndex < 0 || targetIndex >= stories.length) {
      settleViewerGesture();
      viewerGesture = null;
      return;
    }

    expandedDeck.classList.remove('is-gesturing');
    const fromX = Number.parseFloat(expandedDeck.style.getPropertyValue('--viewer-drag-x')) || 0;
    const fromY = Number.parseFloat(expandedDeck.style.getPropertyValue('--viewer-chat-y')) || 0;

    if (!motionIsReduced() && typeof expandedCard.animate === 'function') {
      const exit = expandedCard.animate([
        { transform: `translate3d(${fromX}px, ${fromY}px, 0) scale(.995)`, opacity: 1 },
        {
          transform: `translate3d(${direction === 1 ? -gesture.width * .38 : gesture.width * .38}px, ${fromY}px, 0) scale(.985)`,
          opacity: .38,
        },
      ], {
        duration: 155,
        easing: 'cubic-bezier(.4,0,.25,1)',
        fill: 'forwards',
      });
      try { await exit.finished; } catch (_) { /* pointer release or modal close can interrupt the swipe */ }
      if (viewerClosing || !storyViewer.open) {
        exit.cancel();
        viewerGesture = null;
        return;
      }
      clearViewerGestureStyles();
      goToExpandedStory(targetIndex, 'story.expand.swipe', { animate: false });
      exit.cancel();
      const enter = expandedCard.animate([
        {
          transform: `translate3d(${direction === 1 ? gesture.width * .16 : -gesture.width * .16}px, 0, 0) scale(.992)`,
          opacity: .3,
        },
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
      ], {
        duration: 240,
        easing: 'cubic-bezier(.2,.76,.24,1)',
      });
      enter.finished.catch(() => {});
    } else {
      clearViewerGestureStyles();
      goToExpandedStory(targetIndex, 'story.expand.swipe', { animate: false });
    }
    viewerGesture = null;
  }

  function clearViewerGestureStyles() {
    expandedDeck.style.removeProperty('--viewer-drag-x');
    expandedDeck.style.removeProperty('--viewer-chat-y');
    expandedDeck.classList.remove('is-gesturing');
  }

  function endViewerGesture(event) {
    if (!viewerGesture || event.pointerId !== viewerGesture.pointerId) return;
    const gesture = viewerGesture;
    if (expandedCard.hasPointerCapture(event.pointerId)) expandedCard.releasePointerCapture(event.pointerId);

    if (gesture.axis === 'x') {
      const velocity = gesture.dx / Math.max(1, performance.now() - gesture.startedAt);
      const distance = Math.abs(gesture.dx);
      const threshold = Math.min(82, gesture.width * .2);
      const committed = distance > threshold || (distance > 34 && Math.abs(velocity) > .48);
      const direction = gesture.dx < 0 ? 1 : -1;
      const validTarget = expandedIndex + direction >= 0 && expandedIndex + direction < stories.length;
      if (committed && validTarget) {
        void commitViewerSwipe(direction);
        return;
      }
      settleViewerGesture();
      viewerGesture = null;
      return;
    }

    if (gesture.axis === 'y') {
      const velocity = gesture.dy / Math.max(1, performance.now() - gesture.startedAt);
      const threshold = Math.min(72, Math.max(44, gesture.height * .14));
      const shouldOpen = !gesture.chatWasOpen && (gesture.dy < -threshold || (gesture.dy < -28 && velocity < -.48));
      const shouldClose = gesture.chatWasOpen && (gesture.dy > threshold || (gesture.dy > 28 && velocity > .48));
      const nextOpen = shouldOpen ? true : shouldClose ? false : gesture.chatWasOpen;
      setStoryChatOpen(nextOpen, { source: 'swipe' });
      settleViewerGesture();
      viewerGesture = null;
      return;
    }

    settleViewerGesture();
    viewerGesture = null;
  }

  function openExpandedStory(index, source = stories[index], options = {}) {
    if (storyViewer.open || viewerClosing) return;
    const { openChat = false } = options;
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
    if (openChat) setStoryChatOpen(true, { focus: true, source: 'control' });
    else viewerClose.focus({ preventScroll: true });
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

  function goToExpandedStory(index, action = 'story.expand.select', options = {}) {
    if (!storyViewer.open || viewerClosing) return;
    const targetIndex = Math.max(0, Math.min(stories.length - 1, index));
    if (targetIndex === expandedIndex) return;
    const { animate = true } = options;
    const direction = targetIndex > expandedIndex ? 1 : -1;
    const target = stories[targetIndex];
    const focusWasInChat = expandedChat.contains(document.activeElement);
    if (viewerChatOpen) setStoryChatOpen(false, { immediate: true, source: 'story-select' });
    populateExpandedStory(targetIndex);
    if (focusWasInChat) viewerClose.focus({ preventScroll: true });
    storyViewerOpener = target;
    updateActive(targetIndex);
    goTo(targetIndex, { behavior: 'auto' });
    if (animate) animateExpandedContent(direction);
    emit(action, {
      storyId: target.id,
      index: targetIndex,
      author: target.dataset.author,
      handle: target.dataset.handle,
      direction,
    });
  }

  function closeExpandedStoryImmediate() {
    if (!storyViewer?.open && !viewerClosing) return;
    const target = stories[expandedIndex];
    cancelViewerAnimation();
    cancelViewerGesture();
    setStoryChatOpen(false, { emitChange: false, immediate: true });
    expandedCard.getAnimations().forEach((animation) => animation.cancel());
    if (typeof storyViewer.close === 'function') storyViewer.close();
    else storyViewer.removeAttribute('open');
    document.body.classList.remove('story-viewer-open');
    storyViewer.classList.remove('is-closing');
    viewerClosing = false;
    storyViewerOpener = null;
    if (target) emit('story.collapse', { storyId: target.id, index: expandedIndex });
  }

  async function closeExpandedStory({ returnFocus = true } = {}) {
    if (!storyViewer.open || viewerClosing) return;
    viewerClosing = true;
    cancelViewerGesture();
    setStoryChatOpen(false, { emitChange: false, immediate: true });
    expandedCard.getAnimations().forEach((animation) => animation.cancel());
    storyViewer.classList.add('is-closing');
    const target = stories[expandedIndex];
    goTo(expandedIndex, { behavior: 'auto' });
    await nextFrame();
    if (!storyViewer.open) return;

    const startRect = expandedDeck.getBoundingClientRect();
    const startOpacity = Number.parseFloat(getComputedStyle(expandedDeck).opacity) || 1;
    cancelViewerAnimation();
    const baseRect = expandedDeck.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    let animation = null;

    if (!storyPage.hidden && !motionIsReduced() && targetRect.width && baseRect.width && typeof expandedDeck.animate === 'function') {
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
  expandedChatClose.addEventListener('click', () => setStoryChatOpen(false, { focus: true, source: 'control' }));
  expandedCard.addEventListener('pointerdown', beginViewerGesture);
  expandedCard.addEventListener('pointermove', moveViewerGesture);
  expandedCard.addEventListener('pointerup', endViewerGesture);
  expandedCard.addEventListener('pointercancel', cancelViewerGesture);
  expandedCard.addEventListener('wheel', handleViewerWheel, { passive: false });

  expandedChatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = expandedChatInput.value.trim();
    if (!text) {
      expandedChatInput.focus();
      return;
    }
    const story = stories[expandedIndex];
    emit('story.comment.submit', {
      storyId: story.id,
      index: expandedIndex,
      author: story.dataset.author,
      handle: story.dataset.handle,
      text,
    });
    expandedChatInput.value = '';
    expandedChatInput.focus({ preventScroll: true });
  });

  storyViewer.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (viewerChatOpen) setStoryChatOpen(false, { focus: true, source: 'escape' });
    else void closeExpandedStory();
  });

  storyViewer.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const isEditing = event.target instanceof Element
      && event.target.closest('input, textarea, [contenteditable="true"], .story-viewer__chat-list');
    if (isEditing) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setStoryChatOpen(true, { focus: true, source: 'keyboard' });
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setStoryChatOpen(false, { focus: true, source: 'keyboard' });
      return;
    }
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
    if (!target || target.closest('.story-viewer__deck, .story-viewer__header, .story-viewer__footer, button')) return;
    void closeExpandedStory();
  });

  storyViewer.addEventListener('close', () => {
    cancelViewerAnimation();
    cancelViewerGesture();
    setStoryChatOpen(false, { emitChange: false, immediate: true });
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
      if (storyViewer.open) {
        setStoryChatOpen(!viewerChatOpen, { focus: true, source: 'control' });
      } else {
        openExpandedStory(activeIndex, target, { openChat: true });
      }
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
    openStoryChat(options = {}) {
      if (storyViewer.open) setStoryChatOpen(true, { ...options, source: options.source || 'api' });
    },
    closeStoryChat(options = {}) {
      if (storyViewer.open) setStoryChatOpen(false, { ...options, source: options.source || 'api' });
    },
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
        chatOpen: viewerChatOpen,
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
