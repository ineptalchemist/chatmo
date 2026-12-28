/* Standalone responsive story blueprint. UI actions emit wiring events; no network or production data is used. */
(() => {
  const root = document.documentElement;
  const rail = document.querySelector('.story-rail');
  const stories = [...document.querySelectorAll('.story')];
  const dots = [...document.querySelectorAll('.indicator-dot')];
  const paletteButtons = [...document.querySelectorAll('.palette-button')];
  const activeHandle = document.querySelector('#active-handle');
  const activeComments = document.querySelector('#active-comments');
  const position = document.querySelector('#story-position');
  const hookHandle = document.querySelector('#hook-handle');
  const hookComments = document.querySelector('#hook-comments');
  const paletteFamily = document.querySelector('#palette-family');
  const paletteMode = document.querySelector('#palette-mode');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const previousButton = document.querySelector('.story-arrow--previous');
  const nextButton = document.querySelector('.story-arrow--next');
  const toast = document.querySelector('#blueprint-toast');
  const chooser = document.querySelector('#share-chooser');
  const cameraButton = document.querySelector('.camera-button');

  const validPalettes = {
    'pearl-dark': ['Pearl-nebula', 'dark', '#292333'],
    'pearl-light': ['Pearl-nebula', 'light', '#fff8ed'],
    'sunfade-dark': ['Sunfade', 'dark', '#24201f'],
    'sunfade-light': ['Sunfade', 'light', '#f7eddc'],
  };

  let activeIndex = 0;
  let scrollFrame = 0;
  let settlingScroll = false;
  let settleTimer = 0;
  let toastTimer = 0;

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
      detail: { action, route: '/stories', ...detail },
    }));
    if (announce) showToast(announce);
  }

  function applyPalette(name, persist = true) {
    if (!validPalettes[name]) return;
    const [family, mode, color] = validPalettes[name];
    root.dataset.palette = name;
    paletteFamily.textContent = family;
    paletteMode.textContent = mode;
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
    position.textContent = `${activeIndex + 1} / ${stories.length}`;
    hookHandle.textContent = story.dataset.handle;
    hookComments.textContent = story.dataset.comments;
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
    const targetStory = stories[targetIndex];
    const railRect = rail.getBoundingClientRect();
    const storyRect = targetStory.getBoundingClientRect();
    const left = rail.scrollLeft + storyRect.left - railRect.left - (rail.clientWidth - storyRect.width) / 2;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollBehavior = behavior || (reducedMotion ? 'auto' : 'smooth');

    settlingScroll = true;
    updateActive(targetIndex);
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
      goTo(0);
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
      emit('profile.open', { profileId: target.dataset.profileId }, 'hook · profile.open');
    } else if (action === 'nav.messages') {
      event.preventDefault();
      emit('nav.messages', { route: '/messages' }, 'messages blueprint · next pass');
    } else if (action === 'story.compose') {
      emit('story.compose', { sources: ['camera', 'gallery'] });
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
      if (typeof chooser.hidePopover === 'function' && chooser.matches(':popover-open')) chooser.hidePopover();
    });
  });

  cameraButton?.addEventListener('click', () => {
    if (typeof chooser?.showPopover === 'function') return;
    chooser?.setAttribute('data-open', chooser?.dataset.open === 'true' ? 'false' : 'true');
  });

  document.addEventListener('click', (event) => {
    if (!chooser?.hasAttribute('data-open') || chooser.dataset.open !== 'true') return;
    if (chooser.contains(event.target) || cameraButton.contains(event.target)) return;
    chooser.dataset.open = 'false';
  });

  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => goTo(activeIndex, { behavior: 'auto' }));
  }, { passive: true });

  let savedPalette = '';
  try { savedPalette = localStorage.getItem('chatmo-blueprint-palette') || ''; } catch (_) { /* storage is optional */ }
  applyPalette(validPalettes[savedPalette] ? savedPalette : 'pearl-dark', false);
  updateActive(0);
  requestAnimationFrame(() => goTo(0, { behavior: 'auto' }));

  window.ChatmoBlueprint = Object.freeze({
    emit,
    goTo,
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
  });
})();
