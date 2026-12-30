// URL structure shared by the browser router (src/main.js) and the build-time prerender
// (scripts/prerender.js): which paths exist, which view each shows, and each page's <head> text.
import { GPUS_DATA } from './data/gpus.js';
import { MODELS_DATA } from './data/models.js';
import { BUILDS_DATA } from './data/builds.js';
import { cheapestFittingTotal, tierFit, MIN_CONTEXT_K } from './utils/tierFit.js';
import { COMPARISON_PAIRS, BEST_GPU_MODELS, comparePath, bestGpuPath } from './data/comparisons.js';
import { VRAM_BUDGETS, getVramBudgetSpec, vramPath } from './data/vramBudgets.js';

export const SITE_URL = 'https://airigbuilder.com';
export const SITE_NAME = 'AI Rig Builder';

// The model the home page shows. Its /builds page would duplicate the home page, so it points there.
export const DEFAULT_MODEL_ID = 'llama-3.3-70b';

// The five tabbed sections. GPU detail pages live under the tracker tab.
export const SECTIONS = [
  { view: 'builds', path: '/builds', label: 'Build Sheets' },
  { view: 'playground', path: '/playground', label: 'Rig Playground' },
  { view: 'calculator', path: '/calculator', label: 'Break-Even Calculator' },
  { view: 'tracker', path: '/tracker', label: 'GPU Price Tracker' },
  { view: 'guide', path: '/guide', label: 'Hardware Guide' }
];

/** Canonical URL path of a model's build sheet (the default model's is the home page). */
export const buildPath = (modelId) => (modelId === DEFAULT_MODEL_ID ? '/' : `/builds/${modelId}`);
export const gpuPath = (gpuId) => `/gpu/${gpuId}`;
export { comparePath, bestGpuPath } from './data/comparisons.js';
export { vramPath } from './data/vramBudgets.js';

/** The tab a route belongs to ('gpu' pages sit under the tracker tab). */
export const tabViewFor = (route) => {
  if (route.view === 'gpu' || route.view === 'compare' || route.view === 'badges') return 'tracker';
  if (route.view === 'best-gpu' || route.view === 'vram') return 'builds';
  if (route.view === 'privacy' || route.view === 'about') return 'guide';
  return route.view;
};

/**
 * Maps a pathname to a route, or null when no page exists at that path.
 * Tolerates a trailing slash and a .html suffix so /tracker/ and /tracker.html resolve too.
 */
export function parseRoute(pathname) {
  let p;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  p = p.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/\/+$/, '') || '/';

  if (p === '/') return { view: 'builds', path: '/', home: true };

  if (p === '/builds') return { view: 'builds', path: p, index: true };

  if (p === '/badges') return { view: 'badges', path: p };

  if (p === '/about') return { view: 'about', path: p };

  if (p === '/privacy') return { view: 'privacy', path: p };

  const section = SECTIONS.find(s => s.path === p);
  if (section) return { view: section.view, path: p };

  let m = p.match(/^\/builds\/([^/]+)$/);
  if (m && BUILDS_DATA[m[1]]) return { view: 'builds', path: p, modelId: m[1] };

  m = p.match(/^\/gpu\/([^/]+)$/);
  if (m && GPUS_DATA.some(g => g.id === m[1])) return { view: 'gpu', path: p, gpuId: m[1] };

  m = p.match(/^\/compare\/([^/]+)-vs-([^/]+)$/);
  if (m) {
    const pair = COMPARISON_PAIRS.find(([a, b]) => a === m[1] && b === m[2]);
    if (pair) return { view: 'compare', path: p, gpuIdA: pair[0], gpuIdB: pair[1] };
    return null;
  }

  m = p.match(/^\/best-gpu\/([^/]+)$/);
  if (m && BEST_GPU_MODELS.includes(m[1]) && MODELS_DATA.some(x => x.id === m[1])) {
    return { view: 'best-gpu', path: p, modelId: m[1] };
  }

  m = p.match(/^\/vram\/(\d+)gb$/i);
  if (m) {
    const vramGb = Number(m[1]);
    if (VRAM_BUDGETS.includes(vramGb)) {
      return { view: 'vram', path: vramPath(vramGb), vramGb };
    }
    return null;
  }

  return null;
}

/** Old single-page links (/#tracker etc.) map to their new paths. */
export function legacyHashRoute(hash) {
  const section = SECTIONS.find(s => `#${s.view}` === hash);
  return section ? parseRoute(section.path) : null;
}

/** Every page the site serves (including /builds/llama-3.3-70b, which exists for old links but is not canonical). */
export function allRoutes() {
  return [
    parseRoute('/'),
    ...SECTIONS.map(s => parseRoute(s.path)),
    parseRoute('/badges'),
    parseRoute('/about'),
    parseRoute('/privacy'),
    ...GPUS_DATA.map(g => parseRoute(gpuPath(g.id))),
    ...MODELS_DATA.filter(m => BUILDS_DATA[m.id]).map(m => parseRoute(`/builds/${m.id}`)),
    ...COMPARISON_PAIRS.map(([a, b]) => parseRoute(comparePath(a, b))),
    ...BEST_GPU_MODELS.map(id => parseRoute(bestGpuPath(id))),
    ...VRAM_BUDGETS.map(gb => parseRoute(vramPath(gb)))
  ];
}

export const shortGpuName = (gpu) => gpu.name.replace(/^(NVIDIA (GeForce )?|AMD |Apple )/, '');

export const MAX_TITLE_LENGTH = 65;
export const MAX_DESCRIPTION_LENGTH = 160;

/**
 * Appends ` | ${SITE_NAME}` when the combined title fits within MAX_TITLE_LENGTH (65 chars);
 * otherwise drops the brand suffix for that page without rewriting the base title.
 */
export function formatPageTitle(baseTitle) {
  const full = `${baseTitle} | ${SITE_NAME}`;
  return full.length <= MAX_TITLE_LENGTH ? full : baseTitle;
}

const HOME_META = {
  title: 'AI Rig Builder — The Used-Hardware Price Layer for Local AI',
  description: 'Calculate the cheapest way to run 70B local AI models with real used GPU prices, true total build costs (parts + tax + power), and cloud break-even ROI.'
};

/**
 * Title, description, canonical URL and breadcrumb trail for a route.
 * The prerender writes these into each page's <head>; the router updates them on navigation.
 */
export function pageMeta(route) {
  const crumbs = [{ name: 'Home', path: '/' }];
  let meta;

  if (route.home) {
    meta = { ...HOME_META };
  } else if (route.view === 'builds' && route.modelId) {
    const model = MODELS_DATA.find(m => m.id === route.modelId);
    const sheet = BUILDS_DATA[route.modelId];
    // Only quote tiers that can actually run the model
    const fitting = sheet.tiers.filter(t => !t.fit || t.fit.status !== 'none');
    const cheapest = cheapestFittingTotal(sheet);
    const tiersText = cheapest === null
      ? `None of our ${sheet.tiers.length} listed rigs has enough memory for it yet; see the closest builds and what it needs.`
      : `${fitting.length} build ${fitting.length === 1 ? 'tier' : 'tiers'} from $${cheapest.toLocaleString('en-US')}: parts lists, power draw, and 1st-year cost.`;
    meta = {
      title: formatPageTitle(`${model.name} Local Build: Parts & Cost`),
      description: `What hardware runs ${model.name} locally? ${sheet.vramTarget}. ${tiersText}`
    };
    crumbs.push({ name: 'Build Sheets', path: '/builds' }, { name: model.name, path: route.path });
  } else if (route.view === 'builds') {
    meta = {
      title: formatPageTitle(`Local AI Build Sheets: Hardware for ${MODELS_DATA.length} LLMs Compared`),
      description: `Every local LLM build sheet in one table: VRAM needed, best quant, speed and the cheapest rig for ${MODELS_DATA.length} models from Llama 3.3 70B to Phi-4 Mini.`
    };
    crumbs.push({ name: 'Build Sheets', path: '/builds' });
  } else if (route.view === 'playground') {
    meta = {
      title: formatPageTitle('Local AI Rig Playground: What Can My GPU Run?'),
      description: `Enter the GPU you already own to see which of our ${MODELS_DATA.length} local LLMs run in VRAM, your generation speeds, and the highest-impact upgrade for your budget.`
    };
    crumbs.push({ name: 'Rig Playground', path: '/playground' });
  } else if (route.view === 'calculator') {
    meta = {
      title: formatPageTitle('Local AI vs Cloud GPU Break-Even Calculator'),
      description: 'When does a home AI rig pay for itself? Compare a used dual RTX 3090 build with RunPod and Vast.ai rental, including power costs and resale value.'
    };
    crumbs.push({ name: 'Break-Even Calculator', path: '/calculator' });
  } else if (route.view === 'tracker') {
    const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
    meta = {
      title: formatPageTitle('Used GPU Prices for Local AI: RTX 3090, P40 & More'),
      description: `Weekly median sold eBay prices for the ${GPUS_DATA.length} GPUs that matter for local LLMs, ranked by price per GB of VRAM. RTX 3090 now $${rtx3090.usedStreetPrice} ($${rtx3090.pricePerGb.toFixed(2)}/GB).`
    };
    crumbs.push({ name: 'GPU Price Tracker', path: '/tracker' });
  } else if (route.view === 'guide') {
    meta = {
      title: formatPageTitle('Local AI Hardware Guide: Multi-GPU Gotchas'),
      description: 'Avoid costly multi-GPU mistakes: RTX 3090 transient power spikes, PCIe slot spacing, x8 vs x4 bandwidth, the VRAM math formula and memory thermals.'
    };
    crumbs.push({ name: 'Hardware Guide', path: '/guide' });
  } else if (route.view === 'gpu') {
    const gpu = GPUS_DATA.find(g => g.id === route.gpuId);
    meta = {
      title: formatPageTitle(`${shortGpuName(gpu)} Used Price & History ($${gpu.usedStreetPrice.toLocaleString('en-US')})`),
      description: `${gpu.name} used price: about $${gpu.usedStreetPrice.toLocaleString('en-US')} on eBay (range $${gpu.usedPriceLow.toLocaleString('en-US')}–$${gpu.usedPriceHigh.toLocaleString('en-US')}, $${gpu.pricePerGb.toFixed(2)}/GB VRAM). Price history, pros and cons for local AI.`
    };
    crumbs.push({ name: 'GPU Price Tracker', path: '/tracker' }, { name: gpu.name, path: route.path });
  } else if (route.view === 'compare') {
    const gpuA = GPUS_DATA.find(g => g.id === route.gpuIdA);
    const gpuB = GPUS_DATA.find(g => g.id === route.gpuIdB);
    const nameA = shortGpuName(gpuA);
    const nameB = shortGpuName(gpuB);
    meta = {
      title: formatPageTitle(`${nameA} vs ${nameB}: Local LLM Specs`),
      description: `Compare ${nameA} vs ${nameB} for local LLMs: VRAM, bandwidth, power draw, used prices, and model fit speeds across ${MODELS_DATA.length} models.`
    };
    crumbs.push({ name: 'GPU Price Tracker', path: '/tracker' }, { name: `${nameA} vs ${nameB}`, path: route.path });
  } else if (route.view === 'best-gpu') {
    const model = MODELS_DATA.find(m => m.id === route.modelId);
    meta = {
      title: formatPageTitle(`Best GPU for ${model.name}: VRAM & Speed`),
      description: `Ranked GPU configurations for running ${model.name} locally. Compare single and dual GPU fits, VRAM headroom, speeds, and used market prices.`
    };
    crumbs.push({ name: 'Build Sheets', path: '/builds' }, { name: `Best GPU for ${model.name}`, path: route.path });
  } else if (route.view === 'vram') {
    const spec = getVramBudgetSpec(route.vramGb);
    const gpu = GPUS_DATA.find(g => g.id === spec.gpuId);
    const shortCard = shortGpuName(gpu);
    const refLabel = spec.cardCount > 1 ? `${spec.cardCount}x ${shortCard}` : shortCard;
    const fittingCount = MODELS_DATA.filter(
      m => tierFit(m, { memoryGb: spec.vramGb }, { contextK: MIN_CONTEXT_K, kvScale: 1 }).status !== 'none'
    ).length;
    meta = {
      title: formatPageTitle(`What Can I Run on ${spec.vramGb}GB VRAM?`),
      description: `${fittingCount} of ${MODELS_DATA.length} local LLMs fit in ${spec.vramGb}GB VRAM (${refLabel}, ${gpu.bandwidth} GB/s). Largest fitting quants and bandwidth-bound speed estimates.`
    };
    crumbs.push({ name: 'Build Sheets', path: '/builds' }, { name: `${spec.vramGb}GB VRAM`, path: route.path });
  } else if (route.view === 'badges') {
    meta = {
      title: formatPageTitle('Embeddable Used GPU Price Badges'),
      description: `Embed live SVG used GPU price badges for all ${GPUS_DATA.length} tracked cards in READMEs and websites, linking to real-time price history.`
    };
    crumbs.push({ name: 'GPU Price Tracker', path: '/tracker' }, { name: 'Price Badges', path: '/badges' });
  } else if (route.view === 'about') {
    meta = {
      title: formatPageTitle('About AiRigBuilder & Price Methodology'),
      description: 'Who runs AiRigBuilder, how weekly used GPU prices are collected from sold eBay listings, how to report a wrong price, and how to reach us.'
    };
    crumbs.push({ name: 'About', path: '/about' });
  } else if (route.view === 'privacy') {
    meta = {
      title: formatPageTitle('Privacy Policy & Affiliate Disclosure'),
      description: 'How AiRigBuilder handles price-alert emails, anonymous click counters, Upstash, Resend, Vercel, unsubscribes, data deletion, and affiliate links.'
    };
    crumbs.push({ name: 'Privacy Policy', path: '/privacy' });
  }

  return {
    ...meta,
    description: meta.description,
    canonical: `${SITE_URL}${route.view === 'builds' && route.modelId ? buildPath(route.modelId) : route.path}`,
    breadcrumbs: crumbs
  };
}

/** False for pages that point their canonical elsewhere (kept out of the sitemap). */
export const isCanonical = (route) => pageMeta(route).canonical === `${SITE_URL}${route.path}`;
