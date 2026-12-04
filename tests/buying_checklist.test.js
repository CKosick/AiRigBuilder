import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GPUS_DATA } from '../src/data/gpus.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { renderBuyingChecklistHtml } from '../src/components/buyingChecklist.js';
import { AFFILIATE_LINK_REL, formatAffiliateUrl } from '../src/config/affiliates.js';
import { validateClickPayload } from '../api/click.js';

const PILOT_GPU_IDS = ['rtx-3090', 'rtx-4090', 'rtx-5090', 'rtx-3060-12gb', 'rtx-4060-ti-16gb'];

describe('GPU Buying Checklist Pilot (5 cards only)', () => {
  it('defines buyingChecklist on exactly the 5 pilot cards and leaves the other 14 undefined', () => {
    const withChecklist = GPUS_DATA.filter(g => g.buyingChecklist !== undefined).map(g => g.id);
    assert.deepEqual([...withChecklist].sort(), [...PILOT_GPU_IDS].sort());
    assert.equal(GPUS_DATA.length - withChecklist.length, 14, '14 non-pilot cards have no checklist field');
  });

  it('renders buying checklist on the 5 pilot GPU pages and renders nothing on the other 14', () => {
    for (const gpu of GPUS_DATA) {
      const fragment = renderBuyingChecklistHtml(gpu);
      const pageHtml = renderGpuDetailHtml(gpu);
      if (PILOT_GPU_IDS.includes(gpu.id)) {
        assert.ok(fragment.includes('Used Buying Checklist'), `${gpu.id} fragment has checklist heading`);
        assert.ok(pageHtml.includes('class="gpu-detail-card gpu-buying-checklist"'), `${gpu.id} page renders checklist`);
      } else {
        assert.equal(fragment, '', `${gpu.id} non-pilot must return empty checklist`);
        assert.ok(!pageHtml.includes('gpu-buying-checklist'), `${gpu.id} page must render no checklist`);
        assert.ok(!pageHtml.includes('Used Buying Checklist'), `${gpu.id} page must have no filler checklist heading`);
      }
    }
  });

  it('routes accessory links through existing affiliate routing with valid click tracking and no accessory prices', () => {
    for (const id of PILOT_GPU_IDS) {
      const gpu = GPUS_DATA.find(g => g.id === id);
      assert.ok(gpu?.buyingChecklist?.items?.length >= 3, `${id} has specific checklist items`);
      const accessories = gpu.buyingChecklist.accessories || [];
      assert.ok(accessories.length >= 2, `${id} has accessory links`);

      const pageHtml = renderGpuDetailHtml(gpu);
      for (const acc of accessories) {
        assert.equal(acc.price, undefined, `${id} accessory "${acc.label}" must not carry a tracked price`);
        assert.ok(!acc.url.includes('tag='), `${id} raw accessory URL must stay untagged in gpus.js`);
        const expectedHref = formatAffiliateUrl(acc.url, acc.merchant, `gpu-${gpu.id}-checklist`);
        assert.ok(expectedHref.includes('tag=airigbuilder-20'), `${id} accessory routes through affiliate tag`);
        const escapedHref = expectedHref.replace(/&/g, '&amp;');
        assert.ok(pageHtml.includes(`href="${escapedHref}"`), `${id} page uses routed affiliate URL`);
      }

      const clickMatches = [...pageHtml.matchAll(/class="btn-secondary btn-text-sm" data-click-merchant="([^"]+)" data-click-id="(gpu:[^"]+:checklist-[^"]+)"/g)];
      assert.equal(clickMatches.length, accessories.length, `${id} click attributes match accessories`);
      for (const [, merchant, linkId] of clickMatches) {
        assert.equal(
          validateClickPayload({ path: `/gpu/${id}`, merchant, linkId }).valid,
          true,
          `${id} accessory click payload valid`
        );
      }
      assert.ok(pageHtml.includes(`rel="${AFFILIATE_LINK_REL}"`), `${id} accessory links carry sponsored rel`);
    }
  });
});
