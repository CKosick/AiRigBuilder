// Theme preference storage and Chart.js CSS token resolution.
// First-visit default is always dark unless the user explicitly toggles light theme.

export const THEME_STORAGE_KEY = 'airigbuilder:theme';
export const DEFAULT_THEME = 'dark';
export const VALID_THEMES = new Set(['dark', 'light']);

export function normalizeTheme(value) {
  return VALID_THEMES.has(value) ? value : null;
}

export function getStoredTheme(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function getActiveTheme({
  root = typeof document !== 'undefined' ? document.documentElement : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
} = {}) {
  const attr = normalizeTheme(root?.getAttribute?.('data-theme'));
  if (attr) return attr;
  return getStoredTheme(storage) || DEFAULT_THEME;
}

export function applyTheme(theme, {
  persist = true,
  root = typeof document !== 'undefined' ? document.documentElement : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  win = typeof window !== 'undefined' ? window : null
} = {}) {
  const next = normalizeTheme(theme) || DEFAULT_THEME;
  if (root && typeof root.setAttribute === 'function') {
    if (next === DEFAULT_THEME) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', next);
  }
  if (persist && storage && typeof storage.setItem === 'function') {
    try {
      storage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore private-mode storage errors
    }
  }
  if (win && typeof win.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    win.dispatchEvent(new CustomEvent('airigbuilder:theme-change', { detail: { theme: next } }));
  }
  return next;
}

export function toggleTheme(opts = {}) {
  const current = getActiveTheme(opts);
  return applyTheme(current === 'light' ? 'dark' : 'light', opts);
}

const CHART_FALLBACKS = {
  line: '#10b981',
  fill: 'rgba(16, 185, 129, 0.1)',
  cloudLine: '#f59e0b',
  cloudFill: 'rgba(245, 158, 11, 0.1)',
  equityLine: '#94a3b8',
  tooltipBg: '#121824',
  tooltipTitle: '#f1f5f9',
  tooltipBodyCalc: '#94a3b8',
  tooltipBodyHistory: '#10b981',
  tooltipBorder: 'rgba(255, 255, 255, 0.1)',
  grid: 'rgba(255, 255, 255, 0.05)',
  tick: '#64748b'
};

/** Reads Chart.js palette tokens from CSS custom properties, falling back to default dark values. */
export function getChartPalette() {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function' || typeof document === 'undefined') {
    return { ...CHART_FALLBACKS };
  }
  const styles = getComputedStyle(document.documentElement);
  const readVar = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    line: readVar('--chart-line', CHART_FALLBACKS.line),
    fill: readVar('--chart-fill', CHART_FALLBACKS.fill),
    cloudLine: readVar('--chart-cloud-line', CHART_FALLBACKS.cloudLine),
    cloudFill: readVar('--chart-cloud-fill', CHART_FALLBACKS.cloudFill),
    equityLine: readVar('--chart-equity-line', CHART_FALLBACKS.equityLine),
    tooltipBg: readVar('--chart-tooltip-bg', CHART_FALLBACKS.tooltipBg),
    tooltipTitle: readVar('--chart-tooltip-title', CHART_FALLBACKS.tooltipTitle),
    tooltipBodyCalc: readVar('--chart-tooltip-body-calc', CHART_FALLBACKS.tooltipBodyCalc),
    tooltipBodyHistory: readVar('--chart-tooltip-body-history', CHART_FALLBACKS.tooltipBodyHistory),
    tooltipBorder: readVar('--chart-tooltip-border', CHART_FALLBACKS.tooltipBorder),
    grid: readVar('--chart-grid', CHART_FALLBACKS.grid),
    tick: readVar('--chart-tick', CHART_FALLBACKS.tick)
  };
}
