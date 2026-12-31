import './style.css';
import { renderShell } from './components/shell.js';
import { createModelPicker } from './components/modelPicker.js';
import {
  createBreakEvenCalc,
  parseCalculatorCostParam,
  parseCalculatorWattsParam,
  clampRigCost,
  clampSystemWatts
} from './components/breakEvenCalc.js';
import { createPriceTracker } from './components/priceTracker.js';
import { createHardwareGuide } from './components/hardwareGuide.js';
import { createGpuDetail } from './components/gpuDetail.js';
import { createBuildsIndex } from './components/buildsIndex.js';
import { createRigPlayground } from './components/rigPlayground.js';
import { createGpuComparison } from './components/gpuComparison.js';
import { createBestGpu } from './components/bestGpu.js';
import { createVramGuide } from './components/vramGuide.js';
import { createPriceBadges } from './components/priceBadges.js';
import { createCommandPalette } from './components/commandPalette.js';
import { renderHomeFaqHtml } from './components/homeFaq.js';
import { renderHomeHeroHtml } from './components/homeHero.js';
import { renderHomeMarketSnapshotHtml } from './components/homeMarketSnapshot.js';
import { renderAboutPageHtml } from './components/aboutPage.js';
import { renderPrivacyPageHtml } from './components/privacyPage.js';
import { parseRoute, legacyHashRoute, pageMeta, tabViewFor, buildPath, SECTIONS, DEFAULT_MODEL_ID } from './routes.js';
import { initOutboundClickTracking } from './utils/clickTracker.js';
import { syncEbayLinksInRoot } from './config/affiliates.js';
import { getActiveEbayLocale } from './utils/ebayLocale.js';
import { getActiveTheme, toggleTheme } from './utils/theme.js';
import { icon } from './components/icons.js';

document.addEventListener('DOMContentLoaded', () => {
  initOutboundClickTracking(document);
  const app = document.getElementById('app');

  // Old single-page links (/#tracker) move to their real path; unknown paths show the home view
  const legacy = legacyHashRoute(window.location.hash);
  let route = legacy || parseRoute(window.location.pathname) || parseRoute('/');
  if (legacy) history.replaceState(null, '', legacy.path);

  // Production pages arrive pre-rendered (scripts/prerender.js); the dev server serves an empty #app
  if (!app.querySelector('.header-container')) {
    app.innerHTML = renderShell(route);
  }

  // Views & Navigation Controller
  const viewBuilds = document.getElementById('view-builds');
  const viewPlayground = document.getElementById('view-playground');
  const viewCalculator = document.getElementById('view-calculator');
  const viewTracker = document.getElementById('view-tracker');
  const viewGuide = document.getElementById('view-guide');
  const trackerRoot = document.getElementById('tracker-root');
  const gpuDetailRoot = document.getElementById('gpu-detail-root');
  const buildsIndexRoot = document.getElementById('builds-index-root');
  const modelPickerRoot = document.getElementById('model-picker-root');
  const homeFaqRoot = document.getElementById('home-faq-root');
  const homeHeroRoot = document.getElementById('home-hero-root');
  const homeSnapshotRoot = document.getElementById('home-market-snapshot-root');
  const compareRoot = document.getElementById('compare-root');
  const bestGpuRoot = document.getElementById('best-gpu-root');
  const vramRoot = document.getElementById('vram-root');
  const badgesRoot = document.getElementById('badges-root');
  const guideRoot = document.getElementById('guide-root');
  const aboutRoot = document.getElementById('about-root');
  const privacyRoot = document.getElementById('privacy-root');

  // Initialize Subcomponents
  let breakEvenController = null;

  const calcInitialFromSearch = (search) => {
    const cost = parseCalculatorCostParam(search);
    const watts = parseCalculatorWattsParam(search);
    return {
      ...(cost !== null ? { rigUpfrontCost: cost } : {}),
      ...(watts !== null ? { systemWatts: watts } : {})
    };
  };

  const preloadFromSearch = (search) => {
    if (!breakEvenController) return;
    const cost = parseCalculatorCostParam(search);
    const watts = parseCalculatorWattsParam(search);
    if (cost !== null || watts !== null) {
      breakEvenController.preloadRig({
        ...(cost !== null ? { upfrontCost: cost } : {}),
        ...(watts !== null ? { systemWatts: watts } : {})
      });
    }
  };

  const modelPickerController = createModelPicker(modelPickerRoot, (rigData) => {
    const params = new URLSearchParams();
    if (typeof rigData?.upfrontCost === 'number' && Number.isFinite(rigData.upfrontCost)) {
      params.set('cost', String(clampRigCost(rigData.upfrontCost)));
    }
    if (typeof rigData?.systemWatts === 'number' && Number.isFinite(rigData.systemWatts)) {
      params.set('watts', String(clampSystemWatts(rigData.systemWatts)));
    }
    const query = params.toString();
    navigate(parseRoute('/calculator'), { search: query ? `?${query}` : '' });
    if (breakEvenController) {
      breakEvenController.preloadRig(rigData);
    }
  }, {
    initialModelId: route.modelId,
    isHome: Boolean(route.home),
    initialSearch: route.view === 'builds' && !route.index ? window.location.search : '',
    // Picking a model gives the page its shareable /builds/:model URL (the home page for the default
    // model) without adding history entries while preserving build-sheet settings
    onModelChange: (modelId, search = '') => {
      if (route.view === 'builds') {
        navigate(parseRoute(buildPath(modelId)), { replace: true, scroll: false, search });
      }
    },
    onStateChange: (search) => {
      if (route.view === 'builds' && !route.index) {
        const targetUrl = `${window.location.pathname}${search}`;
        if (targetUrl !== `${window.location.pathname}${window.location.search}`) {
          history.replaceState(null, '', targetUrl);
        }
      }
    }
  });

  breakEvenController = createBreakEvenCalc(
    viewCalculator,
    route.view === 'calculator' ? calcInitialFromSearch(window.location.search) : {}
  );
  createPriceTracker(trackerRoot);
  createHardwareGuide(guideRoot || viewGuide);
  createRigPlayground(viewPlayground);
  createBuildsIndex(buildsIndexRoot);
  const gpuDetailController = createGpuDetail(gpuDetailRoot);
  const compareController = createGpuComparison(compareRoot);
  const bestGpuController = createBestGpu(bestGpuRoot);
  const vramGuideController = createVramGuide(vramRoot);
  const badgesController = createPriceBadges(badgesRoot, {
    initialSearch: route.view === 'badges' ? window.location.search : ''
  });
  const cmdkDialog = document.getElementById('cmdk-dialog');
  createCommandPalette(cmdkDialog);

  // Tab switching logic
  const tabButtons = document.querySelectorAll('.nav-tab-btn');
  const views = [
    { id: 'view-builds', view: 'builds', el: viewBuilds },
    { id: 'view-playground', view: 'playground', el: viewPlayground },
    { id: 'view-calculator', view: 'calculator', el: viewCalculator },
    { id: 'view-tracker', view: 'tracker', el: viewTracker },
    { id: 'view-guide', view: 'guide', el: viewGuide }
  ];

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setMeta(selector, attr, value) {
    const el = document.head.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  }

  // Shows the view for a route; does not touch the URL
  function showRoute(next) {
    // Switching models between / and /builds/:model adds or removes the home hero above the
    // picker; keep the picker where it is on screen so the list doesn't jump under the pointer
    const pickerSwitch = route.view === 'builds' && !route.index && next.view === 'builds' && !next.index
      && Boolean(route.home) !== Boolean(next.home);
    const pickerTop = pickerSwitch ? modelPickerRoot.getBoundingClientRect().top : 0;
    // The browser's own scroll anchoring would correct for the hero too; turn it off for this switch
    if (pickerSwitch) document.documentElement.style.overflowAnchor = 'none';
    route = next;
    const targetViewId = `view-${tabViewFor(next)}`;

    tabButtons.forEach(btn => {
      const isActive = btn.getAttribute('data-view') === targetViewId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
    });

    views.forEach(v => {
      const isActive = v.id === targetViewId;
      v.el.classList.toggle('active', isActive);
      v.el.hidden = !isActive;
    });

    if (tabViewFor(next) === 'calculator' && breakEvenController) {
      breakEvenController.show();
    }

    const isGpu = next.view === 'gpu';
    const isCompare = next.view === 'compare';
    const isBadges = next.view === 'badges';
    const isBestGpu = next.view === 'best-gpu';
    const isVram = next.view === 'vram';
    const isAbout = next.view === 'about';
    const isPrivacy = next.view === 'privacy';
    trackerRoot.hidden = isGpu || isCompare || isBadges;
    gpuDetailRoot.hidden = !isGpu;
    compareRoot.hidden = !isCompare;
    if (badgesRoot) badgesRoot.hidden = !isBadges;
    if (guideRoot) guideRoot.hidden = isAbout || isPrivacy;
    if (aboutRoot) {
      if (isAbout && !aboutRoot.firstElementChild) aboutRoot.innerHTML = renderAboutPageHtml();
      aboutRoot.hidden = !isAbout;
    }
    if (privacyRoot) {
      if (isPrivacy && !privacyRoot.firstElementChild) privacyRoot.innerHTML = renderPrivacyPageHtml();
      privacyRoot.hidden = !isPrivacy;
    }
    if (isGpu) gpuDetailController.show(next.gpuId);
    else gpuDetailController.hide();
    if (isCompare) compareController.show(next.gpuIdA, next.gpuIdB);
    if (isBadges && badgesController) badgesController.show(window.location.search);
    buildsIndexRoot.hidden = !next.index;
    bestGpuRoot.hidden = !isBestGpu;
    if (isBestGpu) bestGpuController.show(next.modelId);
    vramRoot.hidden = !isVram;
    if (isVram) vramGuideController.show(next.vramGb);
    // The FAQ belongs to the home page only; pages entered elsewhere fill it on first visit home
    if (next.home && !homeFaqRoot.firstElementChild) homeFaqRoot.innerHTML = renderHomeFaqHtml();
    homeFaqRoot.hidden = !next.home;
    if (next.home && !homeHeroRoot.firstElementChild) homeHeroRoot.innerHTML = renderHomeHeroHtml();
    homeHeroRoot.hidden = !next.home;
    if (homeSnapshotRoot) {
      if (next.home && !homeSnapshotRoot.firstElementChild) homeSnapshotRoot.innerHTML = renderHomeMarketSnapshotHtml();
      homeSnapshotRoot.hidden = !next.home;
    }
    modelPickerRoot.hidden = Boolean(next.index) || isBestGpu || isVram;
    // The home page always shows the default model's build sheet
    if (next.view === 'builds' && !next.index) modelPickerController.selectModel(next.modelId || DEFAULT_MODEL_ID, { home: Boolean(next.home) });

    const meta = pageMeta(next);
    document.title = meta.title;
    setMeta('meta[name="description"]', 'content', meta.description);
    setMeta('link[rel="canonical"]', 'href', meta.canonical);

    if (pickerSwitch) {
      window.scrollBy(0, modelPickerRoot.getBoundingClientRect().top - pickerTop);
      requestAnimationFrame(() => { document.documentElement.style.overflowAnchor = ''; });
    }
  }

  /**
   * Moves to a route with the History API.
   * replace: rewrite the current entry instead of adding one; scroll: jump back to the top.
   */
  function navigate(next, { replace = false, scroll = true, search = '' } = {}) {
    if (!next) return;
    const targetUrl = `${next.path}${search}`;
    if (targetUrl !== `${window.location.pathname}${window.location.search}`) {
      history[replace ? 'replaceState' : 'pushState'](null, '', targetUrl);
    }
    showRoute(next);
    if (scroll) window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }

  // The Build Sheets tab opens the build sheet for the model you were looking at
  // (the /builds index is reached through its links: footer, breadcrumbs, the picker)
  function routeForTab(viewId) {
    const section = SECTIONS.find(s => `view-${s.view}` === viewId);
    if (section.view === 'builds') return parseRoute(buildPath(modelPickerController.getModelId()));
    return parseRoute(section.path);
  }

  tabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const next = routeForTab(btn.getAttribute('data-view'));
      const search = next.view === 'builds' && !next.index ? modelPickerController.getSearchString() : '';
      navigate(next, { search });
    });

    // Arrow keys / Home / End move between tabs (WAI-ARIA tabs pattern).
    // They replace the history entry so arrowing across tabs doesn't fill the back button.
    btn.addEventListener('keydown', (e) => {
      const last = tabButtons.length - 1;
      const next = { ArrowRight: idx === last ? 0 : idx + 1, ArrowLeft: idx === 0 ? last : idx - 1, Home: 0, End: last }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      tabButtons[next].focus();
      const target = routeForTab(tabButtons[next].getAttribute('data-view'));
      const search = target.view === 'builds' && !target.index ? modelPickerController.getSearchString() : '';
      navigate(target, { replace: true, search });
    });
  });

  document.getElementById('skip-link').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('main-content').focus();
  });

  document.getElementById('btn-why-used').addEventListener('click', () => {
    navigate(parseRoute('/guide'));
  });

  const themeToggleBtn = document.getElementById('btn-theme-toggle');
  const syncThemeToggleBtn = (theme = getActiveTheme()) => {
    if (!themeToggleBtn) return;
    const isLight = theme === 'light';
    themeToggleBtn.setAttribute('aria-pressed', String(isLight));
    themeToggleBtn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    themeToggleBtn.innerHTML = icon(isLight ? 'moon' : 'sun');
  };
  syncThemeToggleBtn();
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      syncThemeToggleBtn(toggleTheme());
    });
  }

  // Same-site links (logo, footer, breadcrumbs, GPU names) navigate without a page load.
  // Focus moves to the main content so screen readers start at the new page.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download') || link.getAttribute('href').startsWith('#')) return;
    const url = new URL(link.href);
    if (url.origin !== window.location.origin) return;
    const next = parseRoute(url.pathname);
    if (!next) return;
    e.preventDefault();
    navigate(next, { search: url.search });
    if (next.view === 'calculator') preloadFromSearch(url.search);
    if (next.view === 'builds' && !next.index) modelPickerController.applySearch(url.search);
    if (next.view === 'badges' && badgesController) badgesController.show(url.search);
    document.getElementById('main-content').focus({ preventScroll: true });
  });

  // Back / forward between pages
  window.addEventListener('popstate', () => {
    const next = parseRoute(window.location.pathname) || parseRoute('/');
    showRoute(next);
    if (next.view === 'calculator') preloadFromSearch(window.location.search);
    if (next.view === 'builds' && !next.index) modelPickerController.applySearch(window.location.search);
    if (next.view === 'badges' && badgesController) badgesController.show(window.location.search);
  });

  // In-page links to the old #section anchors still work
  window.addEventListener('hashchange', () => {
    const next = legacyHashRoute(window.location.hash);
    if (next) navigate(next, { replace: true });
  });

  showRoute(route);
  syncEbayLinksInRoot(document, getActiveEbayLocale());
  window.addEventListener('airigbuilder:ebay-locale-change', (e) => {
    syncEbayLinksInRoot(document, e.detail?.locale || getActiveEbayLocale());
  });
});
