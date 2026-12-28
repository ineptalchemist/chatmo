/* Standalone demo controller. No network or framework dependencies. */
(() => {
  const root = document.documentElement;
  const rail = document.querySelector('.story-rail');
  const stories = [...document.querySelectorAll('.story')];
  const dots = [...document.querySelectorAll('.indicator-dot')];
  const paletteButtons = [...document.querySelectorAll('.palette-button')];
  const handle = document.querySelector('#active-handle');
  const comments = document.querySelector('#active-comments');
  const position = document.querySelector('#story-position');
  const paletteFamily = document.querySelector('#palette-family');
  const paletteMode = document.querySelector('#palette-mode');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const previousButton = document.querySelector('.arrow--prev');
  const nextButton = document.querySelector('.arrow--next');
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

  function applyPalette(name) {
    if (!validPalettes[name]) return;
    const [family, mode, color] = validPalettes[name];
    root.dataset.palette = name;
    paletteFamily.textContent = family;
    paletteMode.textContent = mode;
    themeColor.setAttribute('content', color);
    paletteButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.palette === name));
    });
    try { localStorage.setItem('chatmo-demo-palette', name); } catch (_) { /* private storage can reject writes */ }
  }

  function updateActive(index) {
    activeIndex = Math.max(0, Math.min(stories.length - 1, index));
    const story = stories[activeIndex];
    dots.forEach((dot, dotIndex) => {
      if (dotIndex === activeIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    handle.textContent = story.dataset.handle;
    comments.textContent = `${story.dataset.comments} comments`;
    comments.href = `#${story.id}`;
    position.textContent = `story ${activeIndex + 1} / ${stories.length}`;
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

  function goTo(index) {
    const targetIndex = Math.max(0, Math.min(stories.length - 1, index));
    const targetStory = stories[targetIndex];
    const railRect = rail.getBoundingClientRect();
    const storyRect = targetStory.getBoundingClientRect();
    const left = rail.scrollLeft + storyRect.left - railRect.left - (rail.clientWidth - storyRect.width) / 2;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    settlingScroll = true;
    updateActive(targetIndex);
    rail.scrollTo({ left, behavior: reducedMotion ? 'auto' : 'smooth' });
    clearTimeout(settleTimer);
    settleTimer = setTimeout(finishProgrammaticScroll, reducedMotion ? 0 : 420);
  }

  paletteButtons.forEach((button) => button.addEventListener('click', () => applyPalette(button.dataset.palette)));
  previousButton.addEventListener('click', () => goTo(activeIndex - 1));
  nextButton.addEventListener('click', () => goTo(activeIndex + 1));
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

  document.querySelector('.wordmark').addEventListener('click', (event) => {
    event.preventDefault();
    goTo(0);
  });
  document.querySelector('.dock .tab--active').addEventListener('click', (event) => {
    event.preventDefault();
    goTo(0);
  });

  let savedPalette = '';
  try { savedPalette = localStorage.getItem('chatmo-demo-palette') || ''; } catch (_) { /* storage is optional */ }
  applyPalette(validPalettes[savedPalette] ? savedPalette : 'pearl-dark');
  updateActive(0);
  requestAnimationFrame(() => updateActive(nearestCenteredStory()));
})();
