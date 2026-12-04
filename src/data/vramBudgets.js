// VRAM budget pages (/vram/:gb) specification and helpers.
// Maps each budget in [12, 16, 24, 32, 48, 96, 192] to its tracked reference card in GPUS_DATA.

export const VRAM_BUDGETS = [12, 16, 24, 32, 48, 96, 192];

export const vramSlug = (vramGb) => `${vramGb}gb`;
export const vramPath = (vramGb) => `/vram/${vramGb}gb`;

export const VRAM_BUDGET_SPECS = [
  {
    vramGb: 12,
    gpuId: 'rtx-3060-12gb',
    cardCount: 1,
    honestyNote: null
  },
  {
    vramGb: 16,
    gpuId: 'rtx-4060-ti-16gb',
    cardCount: 1,
    honestyNote: null
  },
  {
    vramGb: 24,
    gpuId: 'rtx-3090',
    cardCount: 1,
    honestyNote: null
  },
  {
    vramGb: 32,
    gpuId: 'rtx-5090',
    cardCount: 1,
    honestyNote: null
  },
  {
    vramGb: 48,
    gpuId: 'rtx-3090',
    cardCount: 2,
    honestyNote: 'Honesty note: No single 48 GB discrete GPU is currently tracked in the GPU price tracker. This class is grounded on a dual-card 2x RTX 3090 configuration (48 GB total VRAM), using the single-card 936 GB/s GDDR6X memory bandwidth per site multi-GPU convention.'
  },
  {
    vramGb: 96,
    gpuId: 'rtx-pro-6000-blackwell',
    cardCount: 1,
    honestyNote: null
  },
  {
    vramGb: 192,
    gpuId: 'rtx-pro-6000-blackwell',
    cardCount: 2,
    honestyNote: 'Honesty note: No single 192 GB GPU or tracked 192 GB system is currently in the GPU price tracker. This class is grounded on a dual-card 2x RTX PRO 6000 Blackwell configuration (192 GB total VRAM, 1,792 GB/s per-card GDDR7 bandwidth). Note: build sheets also list an untracked Apple Mac Studio M5 Ultra (256 GB, 192 GB usable unified memory at 1,200 GB/s) without a GPU tracker page.'
  }
];

const SPEC_BY_GB = new Map(VRAM_BUDGET_SPECS.map(s => [s.vramGb, s]));

export function getVramBudgetSpec(vramGb) {
  return SPEC_BY_GB.get(Number(vramGb)) || null;
}

/**
 * Returns the VRAM budget specs associated with a tracked GPU:
 * any class where this GPU is the reference card (single or dual),
 * plus a matching single-card VRAM class if another card shares the exact VRAM capacity.
 *
 * @param {object} gpu - entry from GPUS_DATA
 */
export function getVramBudgetsForGpu(gpu) {
  if (!gpu) return [];
  const matches = [];
  const seen = new Set();

  for (const spec of VRAM_BUDGET_SPECS) {
    if (spec.gpuId === gpu.id || (spec.cardCount === 1 && spec.vramGb === gpu.vram)) {
      if (!seen.has(spec.vramGb)) {
        seen.add(spec.vramGb);
        matches.push(spec);
      }
    }
  }

  return matches;
}
