// Data-driven comparison verdict helper for /compare/:a-vs-:b pages.
// Every figure is derived directly from MODELS_DATA, tierFit, estimateSpeedToks, and GPUS_DATA.
import { MODELS_DATA } from '../data/models.js';
import { tierFit } from './tierFit.js';
import { estimateSpeedToks } from './speedEstimate.js';
import { shortGpuName } from '../routes.js';

export const DEFAULT_PICK_MIN_SAVINGS = 0.25;
export const DEFAULT_PICK_MAX_SPEED_LOSS_RATIO = 1.15;

function formatPrice(value) {
  return `$${value.toLocaleString('en-US')}`;
}

function formatSpeedAdvantage(ratio) {
  if (ratio >= 1.75) {
    return `${ratio.toFixed(1)}×`;
  }
  return `${Math.round((ratio - 1) * 100)}%`;
}

function formatSpeedClauseForDefaultPick(otherOverPickSpeed, otherName) {
  if (1 / otherOverPickSpeed >= 1.03) {
    return `while running about ${formatSpeedAdvantage(1 / otherOverPickSpeed)} faster on shared models`;
  }
  if (otherOverPickSpeed < 1.01) {
    return 'at roughly the same estimated speed on shared models';
  }
  return `while ${otherName} estimates about ${formatSpeedAdvantage(otherOverPickSpeed)} faster on shared models`;
}

function qualifiesAsDefaultPick(pick, other, otherOverPickSpeed) {
  if (pick.fits < other.fits) return false;
  if (!(pick.price > 0 && other.price > 0)) return false;
  const savings = (other.price - pick.price) / other.price;
  if (savings < DEFAULT_PICK_MIN_SAVINGS) return false;
  if (otherOverPickSpeed > DEFAULT_PICK_MAX_SPEED_LOSS_RATIO) return false;
  return true;
}

/**
 * Builds a single-sentence verdict comparing two tracked GPUs purely from stored data.
 * Names a default pick only when one card runs at least as many models, costs >= 25% less,
 * and gives up at most 15% estimated speed on shared models; otherwise states the tradeoff factually.
 *
 * @param {object} gpuA
 * @param {object} gpuB
 * @param {Array<object>} [models=MODELS_DATA]
 */
export function buildComparisonVerdict(gpuA, gpuB, models = MODELS_DATA) {
  let fitCountA = 0;
  let fitCountB = 0;
  const speedRatiosBOverA = [];

  for (const model of models) {
    const fitA = tierFit(model, { memoryGb: gpuA.vram }, { contextK: 8, kvScale: 1 });
    const fitB = tierFit(model, { memoryGb: gpuB.vram }, { contextK: 8, kvScale: 1 });
    const runsA = fitA.status !== 'none';
    const runsB = fitB.status !== 'none';

    if (runsA) fitCountA++;
    if (runsB) fitCountB++;

    if (runsA && runsB && fitA.quant && fitA.quant === fitB.quant) {
      const quantObj = model.quants?.find(q => q.name.split(' ')[0] === fitA.quant);
      if (!quantObj) continue;
      const speedA = estimateSpeedToks(model, quantObj, gpuA.bandwidth);
      const speedB = estimateSpeedToks(model, quantObj, gpuB.bandwidth);
      if (!speedA || !speedB) continue;
      const midA = (speedA.low + speedA.high) / 2;
      const midB = (speedB.low + speedB.high) / 2;
      if (midA > 0 && midB > 0) {
        speedRatiosBOverA.push(midB / midA);
      }
    }
  }

  const sharedModelCount = speedRatiosBOverA.length;
  const speedRatioBOverA = sharedModelCount > 0
    ? speedRatiosBOverA.reduce((sum, r) => sum + r, 0) / sharedModelCount
    : (gpuA.bandwidth > 0 ? gpuB.bandwidth / gpuA.bandwidth : 1);

  const a = {
    gpu: gpuA,
    name: shortGpuName(gpuA),
    fits: fitCountA,
    price: gpuA.usedStreetPrice
  };
  const b = {
    gpu: gpuB,
    name: shortGpuName(gpuB),
    fits: fitCountB,
    price: gpuB.usedStreetPrice
  };

  const totalModels = models.length;
  const stats = {
    fitCountA,
    fitCountB,
    totalModels,
    sharedModelCount,
    speedRatioBOverA,
    priceA: a.price,
    priceB: b.price
  };

  const aQualifies = qualifiesAsDefaultPick(a, b, speedRatioBOverA);
  const bQualifies = qualifiesAsDefaultPick(b, a, 1 / speedRatioBOverA);

  if (aQualifies || bQualifies) {
    const pick = aQualifies ? a : b;
    const other = aQualifies ? b : a;
    const otherOverPickSpeed = aQualifies ? speedRatioBOverA : (1 / speedRatioBOverA);
    const priceDiff = other.price - pick.price;
    const savingsPct = Math.round((priceDiff / other.price) * 100);
    const fitClause = pick.fits === other.fits
      ? `runs the same ${pick.fits} of ${totalModels} tracked models`
      : `runs ${pick.fits} of ${totalModels} tracked models (vs ${other.fits} on ${other.name})`;
    const speedClause = formatSpeedClauseForDefaultPick(otherOverPickSpeed, other.name);

    return {
      verdict: `Default pick: ${pick.name} (${formatPrice(pick.price)} vs ${formatPrice(other.price)}) — it ${fitClause}, costs ${formatPrice(priceDiff)} (${savingsPct}%) less, ${speedClause}.`,
      defaultPickId: pick.gpu.id,
      stats
    };
  }

  // Factual tradeoff branch (no recommendation wording)
  const fasterRatio = Math.max(speedRatioBOverA, 1 / speedRatioBOverA);
  const speedEqual = fasterRatio < 1.03;
  const faster = speedRatioBOverA >= 1 ? b : a;
  const priceDiff = Math.abs(a.price - b.price);
  const cheaper = a.price <= b.price ? a : b;
  const pricier = a.price <= b.price ? b : a;
  const priceEqual = priceDiff === 0;

  let verdict;
  if (a.fits === b.fits) {
    const speedText = speedEqual
      ? 'at roughly the same estimated speed on shared models'
      : `${faster.name} estimates about ${formatSpeedAdvantage(fasterRatio)} faster on shared models`;
    const priceText = priceEqual
      ? `and both cost ${formatPrice(a.price)}`
      : `while ${cheaper.name} costs ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less)`;
    const sep = speedEqual ? ', ' : '; ';
    verdict = `Tradeoff: Both cards run ${a.fits} of ${totalModels} tracked models${sep}${speedText}, ${priceText}.`;
  } else {
    const more = a.fits > b.fits ? a : b;
    const fewer = a.fits > b.fits ? b : a;
    const fitText = `${more.name} runs ${more.fits} of ${totalModels} tracked models (vs ${fewer.fits} on ${fewer.name})`;

    if (speedEqual) {
      const priceText = priceEqual
        ? `and both cost ${formatPrice(a.price)}`
        : (cheaper.gpu.id === more.gpu.id
          ? `at ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less)`
          : `while ${cheaper.name} costs ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less)`);
      verdict = `Tradeoff: ${fitText} at roughly the same estimated speed on shared models, ${priceText}.`;
    } else if (faster.gpu.id === more.gpu.id) {
      const priceText = priceEqual
        ? `and both cost ${formatPrice(a.price)}`
        : (cheaper.gpu.id === more.gpu.id
          ? `at ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less)`
          : `while ${cheaper.name} costs ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less)`);
      verdict = `Tradeoff: ${fitText} and estimates about ${formatSpeedAdvantage(fasterRatio)} faster on shared models, ${priceText}.`;
    } else if (priceEqual) {
      verdict = `Tradeoff: ${fitText}, while ${faster.name} estimates about ${formatSpeedAdvantage(fasterRatio)} faster on shared models, and both cost ${formatPrice(a.price)}.`;
    } else if (cheaper.gpu.id === more.gpu.id) {
      verdict = `Tradeoff: ${fitText} at ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less), while ${faster.name} estimates about ${formatSpeedAdvantage(fasterRatio)} faster on shared models.`;
    } else {
      verdict = `Tradeoff: ${fitText}, while ${faster.name} estimates about ${formatSpeedAdvantage(fasterRatio)} faster on shared models and costs ${formatPrice(cheaper.price)} vs ${formatPrice(pricier.price)} (${formatPrice(priceDiff)} less).`;
    }
  }

  return {
    verdict,
    defaultPickId: null,
    stats
  };
}
