import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILD_URL_DEFAULTS,
  CONTEXT_STEPS,
  KV_PRECISION_OPTIONS,
  parseBuildSearchParams,
  serializeBuildSearchParams,
  buildShareableBuildUrl
} from '../src/utils/buildShareUrl.js';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';
import { BUILDS_DATA } from '../src/data/builds.js';
import { SITE_URL, DEFAULT_MODEL_ID } from '../src/routes.js';

describe('Shareable build links URL state', () => {
  it('omits defaults when serializing default state and returns empty search string', () => {
    assert.equal(serializeBuildSearchParams(BUILD_URL_DEFAULTS), '');
    assert.equal(
      serializeBuildSearchParams({ ...BUILD_URL_DEFAULTS, activeTierId: 'tier-budget-used' }, { defaultTierId: 'tier-budget-used' }),
      ''
    );
    assert.equal(
      buildShareableBuildUrl(DEFAULT_MODEL_ID, BUILD_URL_DEFAULTS),
      `${SITE_URL}/`
    );
  });

  it('round-trips context, kv, tax, hours, kwh, and tier through serialize -> parse', () => {
    const validTiers = BUILDS_DATA['qwen-3-32b'].tiers.map(t => t.id);
    const nonDefaultTier = validTiers[1];
    const input = {
      activeTierId: nonDefaultTier,
      contextK: 32,
      kvPrecision: 'FP8',
      salesTaxRate: 9.5,
      dailyUsageHours: 6,
      kwhRate: 0.22,
      ownedParts: []
    };

    const qs = serializeBuildSearchParams(input, { defaultTierId: validTiers[0] });
    assert.ok(qs.startsWith('?'));
    const params = new URLSearchParams(qs);
    assert.equal(params.get('tier'), nonDefaultTier);
    assert.equal(params.get('context'), '32');
    assert.equal(params.get('kv'), 'fp8');
    assert.equal(params.get('tax'), '9.5');
    assert.equal(params.get('hours'), '6');
    assert.equal(params.get('kwh'), '0.22');

    const roundTripped = parseBuildSearchParams(qs, { validTierIds: validTiers });
    assert.deepEqual(roundTripped, input);

    const url = buildShareableBuildUrl('qwen-3-32b', input, { defaultTierId: validTiers[0] });
    assert.equal(url, `${SITE_URL}/builds/qwen-3-32b${qs}`);
  });

  it('supports every valid context step and KV precision (case-insensitive)', () => {
    for (const step of CONTEXT_STEPS) {
      const parsed = parseBuildSearchParams(`?context=${step}`);
      assert.equal(parsed.contextK, step);
    }

    for (const kv of KV_PRECISION_OPTIONS) {
      assert.equal(parseBuildSearchParams(`?kv=${kv.toLowerCase()}`).kvPrecision, kv);
      assert.equal(parseBuildSearchParams(`?kv=${kv.toUpperCase()}`).kvPrecision, kv);
    }
  });

  it('falls back cleanly to defaults on bad, empty, NaN, or out-of-range params while keeping valid siblings', () => {
    const validTiers = BUILDS_DATA['llama-3.3-70b'].tiers.map(t => t.id);

    // Completely invalid query params -> exact defaults
    const allBad = parseBuildSearchParams(
      '?tier=not-real&context=999&kv=int2&tax=-5&hours=0&kwh=99',
      { validTierIds: validTiers }
    );
    assert.deepEqual(allBad, BUILD_URL_DEFAULTS);

    // Non-numeric / empty / Inf / decimals where disallowed
    const weirdBad = parseBuildSearchParams(
      '?context=abc&kv=&tax=NaN&hours=4.5&kwh=Infinity',
      { validTierIds: validTiers }
    );
    assert.deepEqual(weirdBad, BUILD_URL_DEFAULTS);

    // Out-of-bounds tax (> 12) and kwh (< 0.06) do not clamp to boundary; they fall back to defaults
    const mixed = parseBuildSearchParams(
      '?context=64&kv=q4&tax=15&hours=10&kwh=0.01',
      { validTierIds: validTiers }
    );
    assert.equal(mixed.contextK, 64);
    assert.equal(mixed.kvPrecision, 'Q4');
    assert.equal(mixed.salesTaxRate, BUILD_URL_DEFAULTS.salesTaxRate);
    assert.equal(mixed.dailyUsageHours, 10);
    assert.equal(mixed.kwhRate, BUILD_URL_DEFAULTS.kwhRate);
  });

  it('renders Copy link button beside Copy parts list and reflects parsed state in HTML', () => {
    const parsed = parseBuildSearchParams('?context=32&kv=fp8&tax=9.5&hours=6&kwh=0.22');
    const html = renderModelPickerHtml({ activeModelId: 'qwen-3-32b', ...parsed });

    const copyLinkPos = html.indexOf('id="btn-copy-build-link"');
    const copyPartsPos = html.indexOf('id="btn-copy-parts-list"');
    assert.ok(copyLinkPos !== -1 && copyPartsPos !== -1, 'renders both Copy link and Copy parts list buttons');
    assert.ok(copyLinkPos < copyPartsPos, 'Copy link renders beside Copy parts list inside quick actions');
    assert.ok(html.includes('Copy link'), 'Copy link button has expected label');

    // Context 32K and KV FP8 buttons active
    assert.match(html, /class="filter-btn context-btn active" data-context="32" aria-pressed="true"/);
    assert.match(html, /class="filter-btn kv-btn active" data-kv="FP8" aria-pressed="true"/);
    // Slider values match parsed params
    assert.match(html, /id="tax-slider"[^>]*value="9.5"/);
    assert.match(html, /id="hours-slider"[^>]*value="6"/);
    assert.match(html, /id="kwh-slider"[^>]*value="0.22"/);
  });
});
