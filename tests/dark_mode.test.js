import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  THEME_STORAGE_KEY,
  DEFAULT_THEME,
  getStoredTheme,
  getActiveTheme,
  applyTheme,
  toggleTheme
} from '../src/utils/theme.js';
import { renderShell } from '../src/components/shell.js';
import { parseRoute } from '../src/routes.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8');
const BADGE_SVG_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'utils', 'priceBadgeSvg.js'), 'utf-8');
const BADGE_API_SRC = fs.readFileSync(path.join(ROOT_DIR, 'api', 'badge', '[gpuId].js'), 'utf-8');

function createMockRoot() {
  const attrs = new Map();
  return {
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k)
  };
}

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v))
  };
}

describe('Dark default and Light theme toggle (feat/dark-mode)', () => {
  it('defaults first-time visitors to dark without consulting system preference, and persists choices under airigbuilder:theme', () => {
    assert.equal(THEME_STORAGE_KEY, 'airigbuilder:theme');
    assert.equal(DEFAULT_THEME, 'dark');

    const root = createMockRoot();
    const emptyStorage = createMockStorage();
    assert.equal(getStoredTheme(emptyStorage), null);
    assert.equal(getActiveTheme({ root, storage: emptyStorage }), 'dark');

    const badStorage = createMockStorage({ [THEME_STORAGE_KEY]: 'sepia' });
    assert.equal(getStoredTheme(badStorage), null);
    assert.equal(getActiveTheme({ root, storage: badStorage }), 'dark');

    assert.equal(toggleTheme({ root, storage: emptyStorage }), 'light');
    assert.equal(root.getAttribute('data-theme'), 'light');
    assert.equal(emptyStorage.getItem(THEME_STORAGE_KEY), 'light');
    assert.equal(getActiveTheme({ root, storage: emptyStorage }), 'light');

    assert.equal(applyTheme('dark', { root, storage: emptyStorage }), 'dark');
    assert.equal(root.getAttribute('data-theme'), null);
    assert.equal(emptyStorage.getItem(THEME_STORAGE_KEY), 'dark');
  });

  it('embeds an inline head script applying stored airigbuilder:theme before first paint without prefers-color-scheme', () => {
    const headEnd = INDEX_HTML.indexOf('</head>');
    const head = INDEX_HTML.slice(0, headEnd);
    assert.match(head, /localStorage\.getItem\('airigbuilder:theme'\)/);
    assert.match(head, /document\.documentElement\.setAttribute\('data-theme',\s*t\)/);
    assert.equal(head.includes('prefers-color-scheme'), false, 'first-visit default must stay dark regardless of OS setting');
  });

  it('renders the header theme toggle button and defines [data-theme="light"] tokens in style.css', () => {
    const html = renderShell(parseRoute('/'));
    assert.ok(html.includes('id="btn-theme-toggle"'), 'shell renders header theme toggle button');
    assert.ok(CSS.includes(':root {') && CSS.includes('color-scheme: dark;'));
    assert.ok(CSS.includes('[data-theme="light"] {') && CSS.includes('color-scheme: light;'));
    assert.equal(BADGE_SVG_SRC.includes('data-theme'), false, 'badge SVG stays out of scope');
    assert.equal(BADGE_API_SRC.includes('data-theme'), false, 'badge endpoint stays out of scope');
  });
});
