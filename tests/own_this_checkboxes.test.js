import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDS_DATA } from '../src/data/builds.js';
import { computeTierCosts, renderModelPickerHtml } from '../src/components/modelPicker.js';
import { getTierCloudCallout } from '../src/utils/cloudCallout.js';
import {
  BUILD_URL_DEFAULTS,
  parseBuildSearchParams,
  serializeBuildSearchParams,
  buildShareableBuildUrl
} from '../src/utils/buildShareUrl.js';
import { SITE_URL } from '../src/routes.js';

describe('"I already own this" build-sheet checkboxes', () => {
  const llamaBudgetTier = BUILDS_DATA['llama-3.3-70b'].tiers.find(t => t.id === 'tier-budget-used');
  const llamaBudgetWatts = llamaBudgetTier.estimatedTdpWatts;

  it('excludes ticked parts from subtotal, sales tax, first-year total, calculator link, and cloud payback', () => {
    // Baseline (nothing ticked)
    const base = computeTierCosts(llamaBudgetTier, {
      salesTaxRate: 7,
      dailyUsageHours: 4,
      kwhRate: 0.14,
      ownedParts: []
    });
    assert.equal(base.fullPartsSubtotal, 3237);
    assert.equal(base.partsSubtotal, 3237);
    assert.equal(base.ownedSubtotal, 0);
    assert.equal(base.ownedCount, 0);
    assert.equal(base.taxAmount, Math.round(3237 * 0.07));
    assert.equal(base.firstYearTrueTotal, 3237 + base.taxAmount + base.firstYearPowerCost);

    // Exclude part 0 (GPUs: $1,720) -> remaining = $1,517
    const gpuPrice = llamaBudgetTier.parts[0].price;
    assert.equal(gpuPrice, 1720);
    const partial = computeTierCosts(llamaBudgetTier, {
      salesTaxRate: 7,
      dailyUsageHours: 4,
      kwhRate: 0.14,
      ownedParts: [0]
    });
    assert.equal(partial.partsSubtotal, 1517);
    assert.equal(partial.ownedSubtotal, 1720);
    assert.equal(partial.ownedCount, 1);
    assert.equal(partial.taxAmount, Math.round(1517 * 0.07));
    assert.equal(partial.firstYearPowerCost, base.firstYearPowerCost, '1-year power unchanged when owning parts');
    assert.equal(partial.firstYearTrueTotal, 1517 + partial.taxAmount + base.firstYearPowerCost);

    // Cloud payback recomputes from remaining $1,517 (~30 months at $0.42/hr * 4h * 30.44d)
    const callout = getTierCloudCallout(llamaBudgetTier, { remainingTotal: partial.partsSubtotal });
    assert.equal(callout.tierTotal, 1517);
    assert.equal(
      callout.line,
      "Cheapest cloud option: Vast.ai 2x RTX 3090 at $0.42/hr. At 4 hrs/day, this rig costs about 30 months of those rental fees (rental fees only). (The payback figure above uses RunPod's $1.00/hr rate and includes electricity.)"
    );

    // Rendered HTML shows reduced tier total, owned row, checked checkbox, reduced calc cost, and reduced payback
    const html = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b', ownedParts: [0] });
    assert.ok(html.includes('class="part-row-owned" data-part-index="0"'));
    assert.match(html, /class="part-own-checkbox" data-part-index="0" checked/);
    assert.ok(html.includes('Hardware Parts (remaining):'));
    assert.ok(html.includes('Already Owned (1 part):'));
    assert.ok(html.includes('−$1,720'));
    assert.ok(html.includes(`href="/calculator?cost=1517&watts=${llamaBudgetWatts}"`));
    assert.ok(html.includes('about 30 months of those rental fees'));
    assert.ok(html.includes('<span class="tier-price-big">1,517</span>'));
  });

  it('handles the none-ticked edge cleanly with full totals and omitted URL param', () => {
    const html = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b', ownedParts: [] });
    assert.equal(html.includes('part-row-owned'), false);
    assert.equal(html.includes('Already Owned'), false);
    assert.ok(html.includes(`href="/calculator?cost=3237&watts=${llamaBudgetWatts}"`));
    assert.ok(html.includes('more than 5 years of those rental fees'));
    assert.equal(serializeBuildSearchParams({ ...BUILD_URL_DEFAULTS, ownedParts: [] }), '');
  });

  it('handles the all-ticked edge cleanly ($0 parts, $0 tax, power-only first-year total, 0-month payback)', () => {
    const allIndices = llamaBudgetTier.parts.map((_, idx) => idx);
    const allCosts = computeTierCosts(llamaBudgetTier, {
      salesTaxRate: 9.5,
      dailyUsageHours: 4,
      kwhRate: 0.14,
      ownedParts: allIndices
    });
    assert.equal(allCosts.partsSubtotal, 0);
    assert.equal(allCosts.ownedSubtotal, 3237);
    assert.equal(allCosts.ownedCount, llamaBudgetTier.parts.length);
    assert.equal(allCosts.taxAmount, 0);
    assert.equal(allCosts.firstYearTrueTotal, allCosts.firstYearPowerCost);

    const callout = getTierCloudCallout(llamaBudgetTier, { remainingTotal: allCosts.partsSubtotal });
    assert.equal(callout.tierTotal, 0);
    assert.equal(callout.rawMonths, 0);
    assert.ok(callout.line.includes('$0 remaining'));
    assert.ok(callout.line.includes('Vast.ai 2x RTX 3090 at $0.42/hr (4 hrs/day, rental fees only)'));

    const html = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b', ownedParts: allIndices });
    const checkedCount = (html.match(/class="part-own-checkbox" data-part-index="\d+" checked/g) || []).length;
    assert.equal(checkedCount, llamaBudgetTier.parts.length);
    assert.ok(html.includes(`href="/calculator?cost=0&watts=${llamaBudgetWatts}"`));
    assert.ok(html.includes('<span class="tier-price-big">0</span>'));
    assert.ok(html.includes('All parts marked as owned ($0 remaining):'));
  });

  it('round-trips ticked parts through the share-link codec and safely ignores invalid indices', () => {
    const partCount = llamaBudgetTier.parts.length;
    const validTiers = BUILDS_DATA['llama-3.3-70b'].tiers.map(t => t.id);
    const state = {
      activeTierId: 'tier-budget-used',
      contextK: 32,
      kvPrecision: 'FP8',
      salesTaxRate: 8.5,
      dailyUsageHours: 6,
      kwhRate: 0.18,
      ownedParts: [3, 0, 3]
    };

    const qs = serializeBuildSearchParams(state, { defaultTierId: 'tier-budget-used', partCount });
    assert.equal(qs, '?context=32&kv=fp8&tax=8.5&hours=6&kwh=0.18&own=0%2C3');

    const parsed = parseBuildSearchParams(qs, { validTierIds: validTiers, partCount });
    assert.deepEqual(parsed.ownedParts, [0, 3]);
    assert.equal(parsed.contextK, 32);
    assert.equal(parsed.kvPrecision, 'FP8');

    const fullUrl = buildShareableBuildUrl('llama-3.3-70b', state, {
      defaultTierId: 'tier-budget-used',
      partCount
    });
    assert.equal(fullUrl, `${SITE_URL}/${qs}`);

    // Bad own tokens fall back safely to [] while preserving valid sibling params
    const badOnly = parseBuildSearchParams('?context=32&own=abc,-1,1.5,99', {
      validTierIds: validTiers,
      partCount
    });
    assert.deepEqual(badOnly.ownedParts, []);
    assert.equal(badOnly.contextK, 32);

    // Mixed valid + invalid tokens keep only valid indices
    const mixed = parseBuildSearchParams('?own=2,bad,-5,0,99', { partCount });
    assert.deepEqual(mixed.ownedParts, [0, 2]);
  });
});
