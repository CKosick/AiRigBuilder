import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { renderVramGuideHtml } from '../src/components/vramGuide.js';
import { renderRigPlaygroundHtml } from '../src/components/rigPlayground.js';
import { renderCommandPaletteHtml } from '../src/components/commandPalette.js';
import { BUILDS_DATA } from '../src/data/builds.js';

describe('Tone pass and Mac Studio Metal memory copy', () => {
  it('replaces shouty and all-caps labels with calm wording across components', () => {
    const buildHtml = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b' });
    assert.ok(buildHtml.includes('Total cost of ownership'));
    assert.ok(!buildHtml.includes('True Total Ownership Cost Engine'));
    assert.ok(buildHtml.includes('First-year total cost'));
    assert.ok(!buildHtml.includes('True 1st-Year Total Cost'));

    const trackerHtml = renderPriceTrackerHtml();
    assert.ok(trackerHtml.includes('Sort by:'));
    assert.ok(!trackerHtml.includes('>SORT BY:<'));
    assert.ok(trackerHtml.includes('Price-drop alerts'));
    assert.ok(!trackerHtml.includes('Instant Price-Drop Alerts'));
    assert.ok(trackerHtml.includes('Get notified when a GPU hits your target price'));
    assert.ok(!trackerHtml.includes('Never overpay for local AI VRAM'));

    const vramHtml = renderVramGuideHtml(24);
    assert.ok(vramHtml.includes('VRAM budgets:'));
    assert.ok(!vramHtml.includes('>VRAM BUDGETS:<'));

    const playgroundHtml = renderRigPlaygroundHtml();
    assert.ok(playgroundHtml.includes('Single-card upgrade options'));
    assert.ok(!playgroundHtml.includes('Upgrade Engine: Best Single-Card Additions'));

    const cmdkHtml = renderCommandPaletteHtml();
    assert.ok(cmdkHtml.includes('<kbd class="cmdk-kbd-esc">Esc</kbd>'));
  });

  it('keeps Mac Studio M2 Ultra memoryGb at 48 while explaining default 48GB vs sysctl 56GB+', () => {
    const tier = BUILDS_DATA['llama-3.3-70b'].tiers.find(t => t.id === 'tier-best-new');
    assert.ok(tier);
    assert.equal(tier.memoryGb, 48, 'fit math memoryGb remains strictly 48');
    assert.ok(tier.rigSummary.includes('48GB usable by default'), 'states 48GB default allocation');
    assert.ok(tier.rigSummary.includes('56GB+'), 'mentions 56GB+ Metal ceiling');
    assert.ok(tier.rigSummary.includes('iogpu.wired_limit_mb'), 'names the sysctl parameter');
  });
});
