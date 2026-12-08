import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8');

describe('Print stylesheet (@media print)', () => {
  it('defines exactly one @media print block in src/style.css', () => {
    const matches = CSS.match(/@media\s+print\b/g) || [];
    assert.equal(matches.length, 1, 'style.css must have a single @media print block');
  });

  it('hides chrome, forces collapsible sections visible, styles full-width black-on-white tables, and avoids splitting cards', () => {
    const start = CSS.indexOf('@media print');
    assert.ok(start >= 0);
    const block = CSS.slice(start);

    for (const hiddenSelector of [
      '.header-container',
      '.market-ticker',
      '.nav-bar',
      '.footer-container',
      '.model-selector-bar',
      '.context-kv-controls',
      '.mobile-collapse-toggle',
      '.price-alert-banner',
      '.btn-merchant',
      '.tier-share-actions',
      '.cmdk-dialog',
    ]) {
      assert.ok(block.includes(hiddenSelector), `@media print hides ${hiddenSelector}`);
    }

    assert.match(block, /display:\s*none\s*!important/);
    assert.match(block, /\.mobile-collapsible:not\(\.is-expanded\)\s*>\s*\.mobile-collapsible-body[\s\S]*?display:\s*block\s*!important/);
    assert.match(block, /background:\s*#ffffff\s*!important/);
    assert.match(block, /color:\s*#000000\s*!important/);
    assert.match(block, /\.parts-table\s*\{[\s\S]*?width:\s*100%\s*!important/);
    assert.match(block, /\.tier-tab-card[\s\S]*?break-inside:\s*avoid/);
    assert.match(block, /page-break-inside:\s*avoid/);
  });
});
