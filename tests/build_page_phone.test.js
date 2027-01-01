import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { renderModelPickerHtml, createModelPicker } from '../src/components/modelPicker.js';
import { renderPage } from '../scripts/prerender.js';
import { parseRoute } from '../src/routes.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8').replace(/\r\n/g, '\n');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

describe('Build page phone lead and collapsible model picker', () => {
  it('renders mobile lead and collapsed picker wrapper on build pages only, keeping home unchanged and single h1', () => {
    const homeHtml = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b', isHome: true });
    assert.ok(!homeHtml.includes('class="mobile-build-lead"'), 'home page omits mobile build lead');
    assert.ok(!homeHtml.includes('data-collapsible="model-picker"'), 'home page omits picker collapse wrapper');

    const buildHtml = renderModelPickerHtml({ activeModelId: 'deepseek-r1-70b', isHome: false });
    assert.ok(buildHtml.includes('class="mobile-build-lead"'), 'build page renders mobile build lead');
    assert.ok(buildHtml.includes('class="mobile-build-lead-name">DeepSeek-R1-Distill-Llama-70B</div>'));
    assert.match(buildHtml, /class="mobile-build-lead-price">\$[\d,]+<\/div>/);
    assert.match(buildHtml, /<a href="#parts-list" class="btn-primary mobile-build-see-parts">See parts<\/a>/);
    assert.match(
      buildHtml,
      /id="toggle-model-picker"[^>]*data-collapse-target="model-picker"[^>]*aria-expanded="false"[^>]*aria-controls="collapsible-model-picker"[^>]*>Change model<\/button>/
    );
    assert.ok(buildHtml.includes('class="mobile-picker-collapsible" data-collapsible="model-picker"'));
    assert.ok(buildHtml.includes('id="collapsible-model-picker"'));
    assert.ok(buildHtml.includes('class="model-selector-bar"'), 'picker stays in the DOM');

    const fullPage = renderPage(TEMPLATE, parseRoute('/builds/deepseek-r1-70b'));
    const h1Count = (fullPage.match(/<h1\b/g) || []).length;
    assert.equal(h1Count, 1, 'build page keeps exactly one h1');
  });

  it('supports expanded model-picker state via expandedMobileSections', () => {
    const html = renderModelPickerHtml({
      activeModelId: 'deepseek-r1-70b',
      isHome: false,
      expandedMobileSections: ['model-picker']
    });
    assert.ok(html.includes('class="mobile-picker-collapsible is-expanded" data-collapsible="model-picker"'));
    assert.match(html, /id="toggle-model-picker"[^>]*aria-expanded="true"[^>]*>Hide models<\/button>/);
  });

  it('defines desktop-hidden lead and phone-only collapsed picker rules in style.css', () => {
    const blockStart = CSS.indexOf('/* Build Page Phone Lead');
    const marker = '/* === END feat/build-page-phone === */';
    const start = blockStart >= 0 ? blockStart : CSS.indexOf('Build Page Phone Lead & Collapsible Model Picker');
    assert.ok(start >= 0, 'delimited CSS block exists');
    const block = CSS.slice(start, CSS.indexOf(marker, start));
    assert.match(block, /\.mobile-build-lead\s*\{\s*display:\s*none;/);
    assert.match(block, /\.mobile-picker-body\s*\{\s*display:\s*block;/);
    assert.match(block, /@media \(max-width:\s*640px\)/);
    assert.match(block, /\.mobile-picker-collapsible:not\(\.is-expanded\)\s*>\s*\.mobile-picker-body\s*\{\s*display:\s*none;/);
  });

  it('toggles .mobile-picker-collapsible.is-expanded, aria-expanded, and label on #toggle-model-picker click', () => {
    const listeners = new Map();
    const expanded = new Set();
    const toggleBtn = {
      attrs: { 'aria-expanded': 'false' },
      textContent: 'Change model',
      addEventListener(type, fn) { listeners.set(type, fn); },
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k]; }
    };
    const wrapper = {
      classList: {
        toggle(cls, force) {
          if (force === undefined) {
            if (expanded.has(cls)) expanded.delete(cls); else expanded.add(cls);
          } else if (force) {
            expanded.add(cls);
          } else {
            expanded.delete(cls);
          }
        },
        contains(cls) { return expanded.has(cls); }
      }
    };
    const container = {
      innerHTML: '',
      querySelector(sel) {
        if (sel === '#toggle-model-picker') return toggleBtn;
        if (sel === '.mobile-picker-collapsible') return wrapper;
        return null;
      },
      querySelectorAll() { return []; },
      contains() { return false; }
    };
    const prevDoc = globalThis.document;
    globalThis.document = { activeElement: null };
    try {
      createModelPicker(container, null, { initialModelId: 'deepseek-r1-70b', isHome: false });
      assert.ok(listeners.has('click'), 'must attach click listener on #toggle-model-picker');

      listeners.get('click')();
      assert.equal(wrapper.classList.contains('is-expanded'), true);
      assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(toggleBtn.textContent, 'Hide models');

      listeners.get('click')();
      assert.equal(wrapper.classList.contains('is-expanded'), false);
      assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(toggleBtn.textContent, 'Change model');
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it('shows lead and hides picker at 375x812 with no overflow, and stays unchanged at 1280x800 (static layout)', async () => {
    const html = renderPage(TEMPLATE, parseRoute('/builds/deepseek-r1-70b'));
    const server = http.createServer((req, res) => {
      if ((req.url || '').startsWith('/src/style.css')) {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(CSS);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html.replace('</head>', '<link rel="stylesheet" href="/src/style.css"></head>'));
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const browser = await chromium.launch({ headless: true });

    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      await page.goto(`http://127.0.0.1:${port}/builds/deepseek-r1-70b`, { waitUntil: 'domcontentloaded' });

      const phoneBefore = await page.evaluate(() => {
        const lead = document.querySelector('.mobile-build-lead');
        const pickerBody = document.querySelector('#collapsible-model-picker');
        const leadRect = lead.getBoundingClientRect();
        return {
          leadDisplay: getComputedStyle(lead).display,
          leadHeight: leadRect.height,
          pickerDisplay: getComputedStyle(pickerBody).display,
          scrollWidth: document.documentElement.scrollWidth
        };
      });

      assert.equal(phoneBefore.leadDisplay, 'flex');
      assert.ok(phoneBefore.leadHeight > 0);
      assert.equal(phoneBefore.pickerDisplay, 'none');
      assert.ok(phoneBefore.scrollWidth <= 375, `expected no horizontal overflow at 375px, got ${phoneBefore.scrollWidth}`);

      // Desktop: lead hidden, picker visible
      await page.setViewportSize({ width: 1280, height: 800 });
      const desktop = await page.evaluate(() => ({
        leadDisplay: getComputedStyle(document.querySelector('.mobile-build-lead')).display,
        pickerDisplay: getComputedStyle(document.querySelector('#collapsible-model-picker')).display
      }));
      assert.equal(desktop.leadDisplay, 'none');
      assert.equal(desktop.pickerDisplay, 'block');
    } finally {
      await browser.close();
      await new Promise(resolve => server.close(resolve));
    }
  });
});
