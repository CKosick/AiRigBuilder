import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8');

describe('Mobile-only collapse for build page advanced sections', () => {
  it('keeps quant table, context/KV detail, and VRAM breakdown bar in the DOM while defaulting mobile toggles to collapsed', () => {
    const html = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b' });

    for (const [id, toggleId, bodyId] of [
      ['quant-table', 'toggle-quant-table', 'collapsible-quant-table'],
      ['context-kv', 'toggle-context-kv', 'collapsible-context-kv'],
      ['vram-bar', 'toggle-vram-bar', 'collapsible-vram-bar']
    ]) {
      assert.ok(html.includes(`data-collapsible="${id}"`), `renders ${id} wrapper`);
      assert.match(
        html,
        new RegExp(`id="${toggleId}"[^>]*aria-expanded="false"[^>]*aria-controls="${bodyId}"`),
        `${toggleId} starts collapsed with aria-expanded="false"`
      );
      assert.ok(html.includes(`id="${bodyId}"`), `${bodyId} exists in the DOM`);
    }

    // Actual section content remains inside the DOM
    assert.ok(html.includes('class="quant-options"'), 'quant table stays in the DOM');
    assert.ok(html.includes('class="context-kv-controls"'), 'context/KV controls stay in the DOM');
    assert.ok(html.includes('class="vram-breakdown"'), 'VRAM breakdown bar stays in the DOM');
  });

  it('supports expanded state per section via expandedMobileSections', () => {
    const html = renderModelPickerHtml({
      activeModelId: 'llama-3.3-70b',
      expandedMobileSections: ['quant-table', 'vram-bar']
    });

    assert.ok(html.includes('class="mobile-collapsible is-expanded" data-collapsible="quant-table"'));
    assert.ok(html.includes('class="mobile-collapsible" data-collapsible="context-kv"'));
    assert.ok(html.includes('class="mobile-collapsible is-expanded" data-collapsible="vram-bar"'));
    assert.match(html, /id="toggle-quant-table"[^>]*aria-expanded="true"/);
    assert.match(html, /id="toggle-context-kv"[^>]*aria-expanded="false"/);
    assert.match(html, /id="toggle-vram-bar"[^>]*aria-expanded="true"/);
  });

  it('omits VRAM breakdown collapsible wrapper for tier-ram-offload where no VRAM bar renders', () => {
    const html = renderModelPickerHtml({
      activeModelId: 'deepseek-r1-full',
      activeTierId: 'tier-ram-offload'
    });
    assert.ok(!html.includes('data-collapsible="vram-bar"'));
    assert.ok(html.includes('data-collapsible="quant-table"'));
    assert.ok(html.includes('data-collapsible="context-kv"'));
  });

  it('hides collapse toggles and forces bodies open on desktop, collapsing only under mobile breakpoint', () => {
    assert.match(CSS, /\.mobile-collapse-toggle\s*\{\s*display:\s*none;/);
    assert.match(CSS, /\.mobile-collapsible-body\s*\{\s*display:\s*block;/);
    assert.match(
      CSS,
      /@media \(max-width:\s*768px\)[\s\S]*\.mobile-collapsible:not\(\.is-expanded\)\s*>\s*\.mobile-collapsible-body\s*\{\s*display:\s*none;/
    );
  });
});
