// Build sheets per model for AI Rig Builder
// Each model has 3 tiers: Budget Used, Balanced Mix, Best New
import { MODELS_DATA } from './models.js';
import { tierFit, fitHeadline, fitDetail } from '../utils/tierFit.js';
import { estimateSpeedToks, formatTierSpeedLine } from '../utils/speedEstimate.js';

export const PART_PRICES_AS_OF = 'December 2026';
export const PART_PRICES_AS_OF_DATE = '2026-12-14';

// Speed is stored once, on the model (models.js typicalSpeedDual3090); build sheets read it
const speedOf = (modelId) => MODELS_DATA.find(m => m.id === modelId).typicalSpeedDual3090;

export const BUILDS_DATA = {
  // -------------------------------------------------------------
  // 1. LLAMA 3.3 70B
  // -------------------------------------------------------------
  'llama-3.3-70b': {
    modelId: 'llama-3.3-70b',
    title: 'Llama 3.3 70B Inference Rigs',
    vramTarget: '48 GB VRAM (Dual GPU)',
    quantTarget: 'Q4_K_M (42 GB VRAM footprint)',
    speedTarget: speedOf('llama-3.3-70b'),
    tiers: [
      {
        id: 'tier-budget-used',
        name: 'Budget Used Dual-3090',
        badge: 'Community Gold Standard',
        type: 'used',
        accentColor: '#10b981', // emerald
        headline: 'Cheapest way to run full 70B locally at ~20 tokens/sec (typical engine results)',
        rigSummary: 'Dual used RTX 3090 24GB cards on a budget AM4/B550 platform. Delivers 48GB VRAM with NVLink support for the lowest total cost of any 70B-capable build.',
        memoryGb: 48,
        bandwidthGbs: 936,

        estimatedTdpWatts: 820,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB',
            spec: '48GB Total GDDR6X, 936 GB/s, NVLink compatible',
            condition: 'Used (eBay)',
            price: 1600, // 2x $800
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Look for Founder Edition or EVGA FTW3. Dual 24GB fits Q4_K_M at 16k context with an 8-bit KV cache (or 8k context at FP16).'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 5700X (8C / 16T)',
            spec: '65W TDP, 3.4GHz base / 4.6GHz boost, PCIe 4.0',
            condition: 'New (Amazon)',
            price: 196,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09VCHQHZ6',
            notes: 'Low power draw leaves maximum PSU headroom for GPU transient power spikes.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS ROG Strix B550-F Gaming (WiFi)',
            spec: 'Supports dual full-length PCIe slots with 3-slot spacing',
            condition: 'Used / Refurb (eBay)',
            price: 110,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=ASUS+ROG+Strix+B550-F+Gaming',
            notes: 'Crucial: Slot 1 is x16 (PCIe 4.0), bottom slot is x4. For pure inference, x4 PCIe 3.0 has <3% token throughput loss.'
          },
          {
            category: 'RAM',
            name: 'Patriot Viper Steel 64GB (2x32GB) DDR4-3200',
            spec: '64GB DDR4-3200 CL16 dual channel',
            condition: 'New (Amazon)',
            price: 455,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B08689HC45',
            notes: '64GB system RAM allows full model loading into system memory before GPU allocation without crashing.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'EVGA SuperNOVA 1000 G6 (or Corsair RM1000e 1000W 80+ Gold)',
            spec: '1000W 80+ Gold, 4-6 dedicated 8-pin PCIe cables',
            condition: 'New (Amazon / B&H)',
            price: 122,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0DPR5RZ1T',
            notes: 'CRITICAL: Do NOT daisy-chain PCIe cables. Use 4 discrete 8-pin power cables to avoid 3090 transient cutoffs.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Crucial P3 Plus 2TB NVMe M.2 SSD',
            spec: 'Up to 5000 MB/s read, PCIe 4.0',
            condition: 'New (Amazon)',
            price: 419,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B25ML2FH',
            notes: '70B model files are 40GB-45GB each. 2TB holds OS + 20+ quantized models and weights.'
          },
          {
            category: 'Case & Spacing',
            name: 'Fractal Design Meshify 2 or Phanteks Enthoo Pro 2',
            spec: 'Spacious full tower, support for multi-GPU & 3-slot cards',
            condition: 'New (Amazon)',
            price: 192,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0822ZD9NP',
            notes: 'High airflow mesh front panel keeps both 3090s below 74°C during sustained generation.'
          },
          {
            category: 'Cooling & Accessories',
            name: 'Thermalright Peerless Assassin 120 SE + PCIe 4.0 Riser cable',
            spec: 'Dual-tower CPU cooler + 20cm x16 shielded riser',
            condition: 'New (Amazon)',
            price: 57,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/s?k=Thermalright+Peerless+Assassin+120',
            notes: 'Riser allows vertical or lower offset mounting for card 2 if slot spacing on motherboard is tight.'
          }
        ]
      },
      {
        id: 'tier-balanced-mix',
        name: 'Balanced AM5 Dual-3090 / Workstation',
        badge: 'Best Stability & Upgradability',
        type: 'balanced',
        accentColor: '#3b82f6', // blue
        headline: 'Modern AM5 platform with DDR5 + 2x used 3090s & true x8/x8 PCIe lanes',
        rigSummary: 'Pair 2x used RTX 3090s with a modern AMD Ryzen 7000 AM5 motherboard featuring native x8/x8 PCIe lane bifurcation and ATX 3.0 1200W power supply.',
        memoryGb: 48,
        bandwidthGbs: 936,

        estimatedTdpWatts: 860,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB',
            spec: '48GB Total GDDR6X, 936 GB/s',
            condition: 'Used (eBay)',
            price: 1600,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Proven price-to-VRAM sweet spot.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 7700X (8C / 16T, AM5)',
            spec: '105W TDP, 4.5GHz base / 5.4GHz boost, PCIe 5.0 lanes',
            condition: 'New (Amazon)',
            price: 235,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BBHHT8LY',
            notes: 'Fast prompt ingestion and tensor preparation.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS ProArt X870E-CREATOR WiFi',
            spec: 'Dual PCIe 5.0 x16 slots supporting x8/x8 bifurcation with 3-slot gap',
            condition: 'New (Amazon)',
            price: 550,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0DF123GCV',
            notes: 'The holy grail dual-GPU motherboard. Has perfect 3-slot spacing so both thick cards click directly into the board without risers.'
          },
          {
            category: 'RAM',
            name: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30',
            spec: 'DDR5-6000 low latency',
            condition: 'New (Amazon)',
            price: 1300,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CGQ3KS8X',
            notes: 'Fast memory bandwidth speeds up CPU-offloaded layers if testing 120B+ models.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Corsair RM1200e (2025) 1200W 80+ Gold (ATX 3.1)',
            spec: '1200W ATX 3.1 / PCIe 5.1 compliant, fully modular with 12V-2x6 cable',
            condition: 'New (Amazon)',
            price: 228,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0F1N7B8PC',
            notes: 'Handles 1500W transient spikes effortlessly with ATX 3.0 certified voltage smoothing.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Samsung 990 Pro 2TB NVMe PCIe 4.0',
            spec: 'Up to 7450 MB/s read speed',
            condition: 'New (Amazon)',
            price: 385,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
            notes: 'Lightning-fast weights load time: loads 42GB model into VRAM in ~8 seconds.'
          },
          {
            category: 'Case',
            name: 'Lian Li O11 Dynamic EVO XL',
            spec: 'Massive dual-chamber airflow chassis with multi-GPU clearance',
            condition: 'New (Amazon)',
            price: 245,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CHM7L2V7',
            notes: 'Houses two triple-slot cards with bottom intake fans blowing cool room air directly onto GPU intakes.'
          },
          {
            category: 'Cooling & Fans',
            name: 'Arctic Liquid Freezer III 360 AIO + 3x P12 PWM Max Fans',
            spec: '360mm AIO water cooler + high static pressure fans',
            condition: 'New (Amazon)',
            price: 85,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/s?k=Arctic+Liquid+Freezer+III+360',
            notes: 'Keeps CPU whisper silent while leaving full airflow channel open for GPUs.'
          }
        ]
      },
      {
        id: 'tier-best-new',
        name: 'Best New / Turnkey Unified (Mac Studio M2 Ultra)',
        badge: 'Zero Cable Friction / Whisper Silent',
        type: 'new',
        accentColor: '#8b5cf6', // purple
        headline: 'Turnkey Apple Mac Studio M2 Ultra (64GB Unified Memory)',
        rigSummary: 'Apple Mac Studio M2 Ultra with 64GB unified memory (48GB usable by default under macOS Metal, which the fit math uses; 56GB+ is reachable by raising iogpu.wired_limit_mb), 800 GB/s memory bandwidth. Zero multi-GPU cabling, 140W whisper-quiet power draw.',
        memoryGb: 48,
        bandwidthGbs: 800,

        estimatedTdpWatts: 160,
        parts: [
          {
            category: 'Compute Unit',
            name: 'Apple Mac Studio M2 Ultra (24-Core CPU, 60-Core GPU)',
            spec: '64GB Unified Memory (800 GB/s bandwidth) or 128GB option',
            condition: 'Certified Refurbished / New (Apple / B&H)',
            price: 3100,
            merchant: 'B&H / Apple',
            url: 'https://www.bhphotovideo.com/c/product/1770945-REG/apple_mqh63ll_a_mac_studio_with_m2.html',
            notes: 'Unified memory allows allocating 56GB+ directly to Metal/MLX. Fits 70B at Q4_K_M or Q5_K_M completely in VRAM.'
          },
          {
            category: 'Internal Storage',
            name: '1TB Ultra-Fast Internal SSD (7.4 GB/s)',
            spec: 'Integrated with SOC',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Included in base configuration.'
          },
          {
            category: 'External Fast Model Storage',
            name: 'SanDisk Professional PRO-BLADE Transport 2TB NVMe USB 3.2 Gen 2x2 (20Gbps)',
            spec: 'Up to 2,000 MB/s sustained external model storage (USB 3.2 Gen 2x2)',
            condition: 'New (Amazon / B&H)',
            price: 655,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0B3RMCFTG',
            notes: 'Store your entire HuggingFace / GGUF model library without filling internal storage.'
          },
          {
            category: 'Power & Acoustics',
            name: 'Internal 370W Silent Power Supply',
            spec: 'Integrated, idle ~18W, full 70B inference load ~135W',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Draws only 135W under full generation. Electricity costs only a few dollars a month even running 8 hrs/day.'
          }
        ]
      }
    ]
  },

  // -------------------------------------------------------------
  // 2. DEEPSEEK-R1-70B
  // -------------------------------------------------------------
  'deepseek-r1-70b': {
    modelId: 'deepseek-r1-70b',
    title: 'DeepSeek-R1-Distill-Llama-70B Inference Rigs',
    vramTarget: '48 GB VRAM (Dual GPU)',
    quantTarget: 'Q4_K_M or EXL2 4.25bpw',
    speedTarget: speedOf('deepseek-r1-70b'),
    tiers: [
      {
        id: 'tier-budget-used',
        name: 'Budget Used Dual-3090 Reasoning Rig',
        badge: 'Best Value for DeepSeek R1',
        type: 'used',
        accentColor: '#10b981',
        headline: 'Uncompromising chain-of-thought speed on used hardware',
        rigSummary: 'Dual used RTX 3090s running exllamav2 or vLLM. Retains near 100% of o1-level reasoning performance with 48GB VRAM headroom for extended scratchpads.',
        memoryGb: 48,
        bandwidthGbs: 936,

        estimatedTdpWatts: 820,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB',
            spec: '48GB GDDR6X, 936 GB/s bandwidth',
            condition: 'Used (eBay)',
            price: 1600,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Exllamav2 4.0bpw runs at ~22 tok/s with 16k context for long reasoning traces.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 5700X (8C / 16T)',
            spec: '3.4GHz base / 4.6GHz boost, 65W TDP',
            condition: 'New (Amazon)',
            price: 196,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09VCHQHZ6',
            notes: 'Solid baseline CPU for batch scheduling.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS TUF Gaming B550-PLUS (WiFi II)',
            spec: 'AM4 ATX, dual full-length PCIe x16 slots, WiFi 6',
            condition: 'New (Amazon)',
            price: 120,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09K4QMPL9',
            notes: 'Good VRM cooling and plenty of physical clearance between PCIe slots.'
          },
          {
            category: 'RAM',
            name: 'Teamgroup T-Create Expert 64GB (2x32GB) DDR4-3600',
            spec: '64GB DDR4 dual channel kit',
            condition: 'New (Amazon)',
            price: 625,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B091FLPCTM',
            notes: 'High reliability RAM for long-running batch benchmarks.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Montech Century II 1050W 80+ Gold (ATX 3.1)',
            spec: '1050W fully modular ATX 3.1 / PCIe 5.1 with Japanese caps',
            condition: 'New (Amazon)',
            price: 90,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0F3XRMZBM',
            notes: 'Tier A rated on Cultists PSU tier list, suppresses 3090 transient surges.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Crucial T500 2TB NVMe M.2 SSD',
            spec: 'Up to 7400 MB/s read speed',
            condition: 'New (Amazon)',
            price: 490,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CK2TC9XQ',
            notes: 'Loads DeepSeek R1 43GB weights into dual VRAM in under 10 seconds.'
          },
          {
            category: 'Case',
            name: 'Montech Air 903 Max',
            spec: 'High-airflow mesh front with 4x 140mm fans included',
            condition: 'New (Amazon)',
            price: 80,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CB26ZFKV',
            notes: 'Unbeatable budget airflow case. Plenty of depth for 330mm long RTX 3090s.'
          },
          {
            category: 'Cooling & Accessories',
            name: 'Thermalright Phantom Spirit 120 SE',
            spec: '7 heatpipe dual-tower air cooler',
            condition: 'New (Amazon)',
            price: 36,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0H714G7QL',
            notes: 'Cools 100W+ CPUs completely silently.'
          }
        ]
      },
      {
        id: 'tier-balanced-mix',
        name: 'Workstation Dual-A5000 / Dual-3090 AM5',
        badge: 'Maximum Reliability',
        type: 'balanced',
        accentColor: '#3b82f6',
        headline: 'Dual 24GB GPUs with true x8/x8 PCIe lanes and AM5 upgrade path',
        rigSummary: 'Clean dual GPU spacing with Ryzen 7 7700X and 1200W ATX 3.0 power supply. Ready for continuous 24/7 coding agent loops.',
        memoryGb: 48,
        bandwidthGbs: 768,

        estimatedTdpWatts: 860,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB (or 2x RTX A5000)',
            spec: '48GB Total VRAM, 936 GB/s',
            condition: 'Used (eBay)',
            price: 1600,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Fits DeepSeek-R1-70B Q4_K_M + 32K context window.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 7700X (8C / 16T)',
            spec: '5.4GHz boost, DDR5 support, PCIe 5.0',
            condition: 'New (Amazon)',
            price: 235,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BBHHT8LY',
            notes: 'Fast prompt evaluation and tool-calling execution.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS ProArt X870E-CREATOR WiFi',
            spec: 'x8/x8 PCIe 5.0 bifurcation with 3-slot spacing',
            condition: 'New (Amazon)',
            price: 550,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0DF123GCV',
            notes: 'No risers required; cards mount directly with ample breathing gap.'
          },
          {
            category: 'RAM',
            name: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30',
            spec: '64GB DDR5 CL30',
            condition: 'New (Amazon)',
            price: 1300,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CGQ3KS8X',
            notes: 'High speed DDR5.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'be quiet! Pure Power 13 M 1000W 80+ Gold',
            spec: '1000W ATX 3.1 / PCIe 5.1, Cybenetics Platinum rated',
            condition: 'New (Amazon)',
            price: 130,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0FBXX1D17',
            notes: 'Cybenetics Platinum / 80+ Gold efficiency keeps heat and noise low on long inference runs.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Samsung 990 Pro 2TB NVMe SSD',
            spec: '7450 MB/s read',
            condition: 'New (Amazon)',
            price: 385,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
            notes: 'Rapid checkpoint swapping.'
          },
          {
            category: 'Case',
            name: 'Fractal Design Meshify 2 Black',
            spec: 'High-airflow ATX mid-tower, spacious multi-GPU clearance',
            condition: 'New (Amazon)',
            price: 192,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0822ZD9NP',
            notes: 'The highest air-velocity case on the market for multi-GPU setups.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Peerless Assassin 120 SE',
            spec: 'Dual tower air cooler',
            condition: 'New (Amazon)',
            price: 35,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09LGY38L4',
            notes: 'Leaves upper motherboard space open.'
          }
        ]
      },
      {
        id: 'tier-best-new',
        name: 'Apple Mac Studio M3 Ultra (96GB Unified)',
        badge: '72GB Unified / Pure Silence',
        type: 'new',
        accentColor: '#8b5cf6',
        headline: 'Turnkey M3 Ultra with 72GB usable memory at 819 GB/s in pure silence',
        rigSummary: 'Apple Mac Studio M3 Ultra with 96GB unified memory (72GB usable). Zero multi-GPU tensor-parallel sync latency, runs MLX natively in pure silence.',
        memoryGb: 72,
        bandwidthGbs: 819,

        estimatedTdpWatts: 220,
        parts: [
          {
            category: 'Compute Unit',
            name: 'Apple Mac Studio M3 Ultra (96GB)',
            spec: '28-core CPU, 76-core GPU, 96GB unified memory (72GB usable), 819 GB/s',
            condition: 'Used / Refurbished',
            price: 4400,
            merchant: 'eBay / Apple',
            url: 'https://www.ebay.com/sch/i.html?_nkw=Mac+Studio+M3+Ultra+96GB&LH_Sold=1&LH_Complete=1',
            notes: '72GB usable unified memory with 819 GB/s bandwidth. Fits DeepSeek-R1 70B at Q4_K_M with large context.'
          },
          {
            category: 'Internal Storage',
            name: '1TB Ultra-Fast Internal NVMe (7.4 GB/s)',
            spec: 'Integrated SOC storage',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Included in base model.'
          },
          {
            category: 'Power & Cooling',
            name: 'Integrated Ultra-Low Power Acoustic Subsystem',
            spec: '140W max power draw under full reasoning load',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Inaudible fan noise, perfect for quiet home offices.'
          }
        ]
      }
    ]
  },

  // -------------------------------------------------------------
  // 3. QWEN 2.5 72B
  // -------------------------------------------------------------
  'qwen-2.5-72b': {
    modelId: 'qwen-2.5-72b',
    title: 'Qwen 2.5 72B Instruct Inference Rigs',
    vramTarget: '48 GB VRAM (Dual GPU)',
    quantTarget: 'Q4_K_M (44 GB VRAM footprint)',
    speedTarget: speedOf('qwen-2.5-72b'),
    tiers: [
      {
        id: 'tier-budget-used',
        name: 'Budget Used Dual-3090 Coding Rig',
        badge: 'Best for 128K Code Ingestion',
        type: 'used',
        accentColor: '#10b981',
        headline: 'Full 72B coding monster at home on used hardware',
        rigSummary: 'Dual used RTX 3090s providing 48GB VRAM. Handles full repositories and long coding generation in Cursor/Aider with local privacy.',
        memoryGb: 48,
        bandwidthGbs: 936,

        estimatedTdpWatts: 820,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB',
            spec: '48GB GDDR6X, 936 GB/s',
            condition: 'Used (eBay)',
            price: 1600,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Dual 3090s allow running Qwen 2.5 72B Q4_K_M at 17 tok/s.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 5700X (8C / 16T)',
            spec: '3.4GHz base / 4.6GHz boost, 65W TDP',
            condition: 'New (Amazon)',
            price: 196,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09VCHQHZ6',
            notes: 'Efficient host processor.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS TUF Gaming B550-PLUS (WiFi II)',
            spec: '2x PCIe x16 slots, durable components',
            condition: 'New (Amazon)',
            price: 120,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09K4QMPL9',
            notes: 'Generous slot layout for multi-GPU airflow.'
          },
          {
            category: 'RAM',
            name: 'Patriot Viper Steel 64GB (2x32GB) DDR4-3200',
            spec: '64GB DDR4-3200 CL16 dual channel',
            condition: 'New (Amazon)',
            price: 455,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B08689HC45',
            notes: 'Ample system memory for KV cache swapping.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Corsair RM1000e (2023) 1000W 80+ Gold (ATX 3.0)',
            spec: '1000W fully modular, PCIe 5.0 ready',
            condition: 'New (Amazon / B&H)',
            price: 122,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0DPR5RZ1T',
            notes: 'Compact length (140mm) leaves plenty of room for case cable routing.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Western Digital Black SN770 2TB NVMe M.2',
            spec: 'Up to 5150 MB/s read speed',
            condition: 'New (Amazon)',
            price: 445,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09QV5KJHV',
            notes: 'DRAM-less HMB tech offers fantastic price-to-performance for sequential weights.'
          },
          {
            category: 'Case',
            name: 'Fractal Design Meshify 2 Black',
            spec: 'High-airflow ATX mid-tower, spacious multi-GPU clearance',
            condition: 'New (Amazon)',
            price: 192,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0822ZD9NP',
            notes: 'Accommodates two full-length 3090s with front intake clearance.'
          },
          {
            category: 'Cooling & Accessories',
            name: 'Thermalright Peerless Assassin 120 SE',
            spec: 'Dual-tower CPU cooler',
            condition: 'New (Amazon)',
            price: 35,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09LGY38L4',
            notes: 'Keeps CPU frosty.'
          }
        ]
      },
      {
        id: 'tier-balanced-mix',
        name: 'Dual RTX 4090 / 3090 Hybrid AM5',
        badge: 'High Speed Hybrid',
        type: 'balanced',
        accentColor: '#3b82f6',
        headline: '1x RTX 4090 + 1x RTX 3090 (48GB total) or Dual 3090 AM5',
        rigSummary: 'Combines Ada compute speed with Ampere VRAM capacity on a PCIe 5.0 AM5 platform with 64GB DDR5 memory.',
        memoryGb: 48,
        bandwidthGbs: 936,

        estimatedTdpWatts: 880,
        parts: [
          {
            category: 'GPU (Primary + Secondary)',
            name: '2x NVIDIA GeForce RTX 3090 24GB',
            spec: '48GB GDDR6X, 936 GB/s',
            condition: 'Used (eBay)',
            price: 1600,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: 'Dual 3090 setup.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 9 7900X (12C / 24T)',
            spec: '12-core Zen 4, 4.7GHz base / 5.6GHz boost',
            condition: 'New (Amazon)',
            price: 315,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BBJ59WJ4',
            notes: 'Extra CPU cores accelerate parallel compilation alongside local AI inference.'
          },
          {
            category: 'Motherboard',
            name: 'ASUS ProArt X870E-CREATOR WiFi',
            spec: 'Dual PCIe 5.0 x16 slots with x8/x8 bifurcation',
            condition: 'New (Amazon)',
            price: 550,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0DF123GCV',
            notes: 'Direct 3-slot dual-GPU placement.'
          },
          {
            category: 'RAM',
            name: 'G.Skill Ripjaws S5 64GB (2x32GB) DDR5-6000',
            spec: '64GB DDR5 kit',
            condition: 'New (Amazon)',
            price: 1250,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B2X1QBYW',
            notes: 'Low profile heatspreaders ensure CPU cooler compatibility.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Seasonic FOCUS GX-1000 ATX 3.0 1000W 80+ Gold',
            spec: '1000W fully modular with 12V-2x6 cable',
            condition: 'New (Amazon / B&H)',
            price: 199,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0DLFKRJDC',
            notes: '10-year warranty, industrial grade Japanese capacitors.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Samsung 990 Pro 2TB NVMe SSD',
            spec: '7450 MB/s read speed',
            condition: 'New (Amazon)',
            price: 385,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
            notes: 'Fast NVMe storage.'
          },
          {
            category: 'Case',
            name: 'Lian Li LANCOOL 217',
            spec: 'High-airflow ATX mid-tower with 5 PWM fans',
            condition: 'New (Amazon)',
            price: 120,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0DWF95QP7',
            notes: 'Side mesh shrouds vent GPU heat away immediately.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Phantom Spirit 120 SE',
            spec: 'High performance air cooler',
            condition: 'New (Amazon)',
            price: 36,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0H714G7QL',
            notes: 'Zero pump failure risk.'
          }
        ]
      },
      {
        id: 'tier-best-new',
        name: 'Apple Mac Studio M3 Ultra (96GB Unified)',
        badge: '72GB Unified / Pure Silence',
        type: 'new',
        accentColor: '#8b5cf6',
        headline: 'Run Qwen 2.5 72B on M3 Ultra with 72GB usable memory at 819 GB/s',
        rigSummary: 'Apple Mac Studio M3 Ultra with 96GB unified memory (72GB usable). Zero multi-GPU cabling and 819 GB/s bandwidth.',
        memoryGb: 72,
        bandwidthGbs: 819,

        estimatedTdpWatts: 220,
        parts: [
          {
            category: 'Compute Unit',
            name: 'Apple Mac Studio M3 Ultra (96GB)',
            spec: '28-core CPU, 76-core GPU, 96GB unified memory (72GB usable), 819 GB/s',
            condition: 'Used / Refurbished',
            price: 4400,
            merchant: 'eBay / Apple',
            url: 'https://www.ebay.com/sch/i.html?_nkw=Mac+Studio+M3+Ultra+96GB&LH_Sold=1&LH_Complete=1',
            notes: 'Fits Qwen 72B Q5_K_M or Q8 with gigantic context buffers.'
          },
          {
            category: 'Internal Storage',
            name: '1TB Ultra-Fast Internal SSD',
            spec: 'Included',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Apple high speed unified bus.'
          },
          {
            category: 'Power & Acoustics',
            name: 'Integrated 370W Silent Power Supply',
            spec: 'Included',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Runs under 150W total.'
          }
        ]
      }
    ]
  },

  // -------------------------------------------------------------
  // 4. MISTRAL NEMO 12B / SMALL 24B
  // -------------------------------------------------------------
  'mistral-nemo-12b': {
    modelId: 'mistral-nemo-12b',
    title: 'Mistral NeMo 12B / Small 24B Rigs',
    vramTarget: '16 - 24 GB VRAM (Single GPU)',
    quantTarget: 'Q8_0 or FP16 unquantized',
    speedTarget: speedOf('mistral-nemo-12b'),
    tiers: [
      {
        id: 'tier-budget-used',
        name: 'Budget Used Single RTX 3090 24GB',
        badge: 'Unquantized FP16 on Budget',
        type: 'used',
        accentColor: '#10b981',
        headline: 'Full unquantized FP16 weights on a budget build',
        rigSummary: 'Single used RTX 3090 24GB card with a budget AM4 platform. Delivers 24GB VRAM to run 12B-24B models with zero quantization loss at 50+ tokens/sec.',
        memoryGb: 24,
        bandwidthGbs: 936,

        estimatedTdpWatts: 480,
        parts: [
          {
            category: 'GPU',
            name: '1x NVIDIA GeForce RTX 3090 24GB',
            spec: '24GB GDDR6X, 936 GB/s bandwidth',
            condition: 'Used (eBay)',
            price: 800,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
            notes: '24GB fits Mistral NeMo 12B at FP16 or Mistral Small 24B at Q5_K_M with 32K context.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 5 5600 (6C / 12T)',
            spec: '65W TDP, 3.5GHz base / 4.4GHz boost',
            condition: 'New (Amazon)',
            price: 139,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09VCHR1VH',
            notes: 'Plenty of performance for single-GPU inference.'
          },
          {
            category: 'Motherboard',
            name: 'MSI B550M PRO-VDH WiFi',
            spec: 'Micro-ATX with WiFi & PCIe 4.0 x16',
            condition: 'New (Amazon)',
            price: 91,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B089D1YG11',
            notes: 'Budget board with solid PCIe 4.0 slot support.'
          },
          {
            category: 'RAM',
            name: 'Silicon Power 32GB (2x16GB) DDR4-3200',
            spec: '32GB DDR4 kit',
            condition: 'New (Amazon)',
            price: 250,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B092ZCVHS8',
            notes: '32GB system memory easily handles 12B-24B models.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Corsair RM750e 750W 80+ Gold (ATX 3.0)',
            spec: '750W fully modular ATX 3.0',
            condition: 'New (Amazon / B&H)',
            price: 90,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0DPR6X7JX',
            notes: 'Provides ample headroom for a single 3090 (350W TDP).'
          },
          {
            category: 'Storage (SSD)',
            name: 'Teamgroup MP44L 1TB NVMe M.2 SSD',
            spec: 'Up to 5000 MB/s read speed',
            condition: 'New (Amazon)',
            price: 165,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B9Y3DB2K',
            notes: '1TB holds OS + dozens of 12B-24B model checkpoints.'
          },
          {
            category: 'Case',
            name: 'DeepCool CC560 V2 / Montech X3 Mesh',
            spec: 'Mid-tower with pre-installed fans',
            condition: 'New (Amazon)',
            price: 70,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09246FCTZ',
            notes: 'Good front mesh ventilation.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Assassin X 120 Refined SE',
            spec: 'Single tower CPU air cooler',
            condition: 'New (Amazon)',
            price: 18,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09LHBFPJ6',
            notes: 'Silent budget cooler for 65W CPU.'
          }
        ]
      },
      {
        id: 'tier-balanced-mix',
        name: 'New RTX 4060 Ti 16GB Ultra-Efficient Rig',
        badge: 'Sub-250W Whisper Quiet',
        type: 'balanced',
        accentColor: '#3b82f6',
        headline: 'Modern Ada Lovelace 16GB rig with sub-250W power draw',
        rigSummary: 'Brand new RTX 4060 Ti 16GB with 165W TDP. Silent, brand-new components with 3-year warranties throughout.',
        memoryGb: 16,
        bandwidthGbs: 288,

        estimatedTdpWatts: 240,
        parts: [
          {
            category: 'GPU',
            name: 'NVIDIA GeForce RTX 4060 Ti 16GB',
            spec: '16GB GDDR6, 165W TDP, Ada Lovelace',
            condition: 'New (Amazon / B&H)',
            price: 500,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/s?k=RTX+4060+Ti+16GB',
            notes: '16GB runs Mistral NeMo at Q6_K (12 GB) with ~16K context, all under 165W. Q8_0 (15 GB) leaves almost no room for context on this card.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 5 7600 (6C / 12T, AM5)',
            spec: '65W TDP, Zen 4, DDR5 support',
            condition: 'New (Amazon)',
            price: 246,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BMQJWBDM',
            notes: 'Modern AM5 platform with long upgrade path.'
          },
          {
            category: 'Motherboard',
            name: 'ASRock B650M-HDV/M.2',
            spec: 'AM5 B650, PCIe 5.0 M.2 slot',
            condition: 'New (Amazon)',
            price: 150,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BY6YRT41',
            notes: 'Award-winning budget AM5 motherboard with strong VRMs.'
          },
          {
            category: 'RAM',
            name: 'Crucial Pro 32GB (2x16GB) DDR5-5600',
            spec: '32GB DDR5 dual channel',
            condition: 'New (Amazon)',
            price: 563,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0C2B7W1W4',
            notes: 'Fast DDR5 system memory.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'MSI MAG A650BN 650W 80+ Bronze',
            spec: '650W 80+ Bronze, compact ATX',
            condition: 'New (Amazon)',
            price: 55,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0991TZ399',
            notes: 'Massive safety margin for 240W total system load.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Crucial P3 Plus 1TB NVMe M.2 SSD',
            spec: 'PCIe 4.0 up to 5000 MB/s',
            condition: 'New (Amazon)',
            price: 270,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B25NXWC7',
            notes: 'Fast boot and model storage.'
          },
          {
            category: 'Case',
            name: 'Cooler Master Elite 301 Lite Micro-ATX',
            spec: 'High-airflow micro-ATX case, 365mm GPU clearance',
            condition: 'New (Amazon)',
            price: 50,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0D7N5WPF3',
            notes: 'Compact desk footprint.'
          },
          {
            category: 'Cooling',
            name: 'AMD Wraith Stealth (Included with CPU)',
            spec: 'Stock 65W cooler',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Included in CPU retail box.'
          }
        ]
      },
      {
        id: 'tier-best-new',
        name: 'Single RTX 4090 24GB Blazing Speed Rig',
        badge: 'Top Token Velocity',
        type: 'new',
        accentColor: '#8b5cf6',
        headline: 'Maximum tok/s speed: 90+ tok/s on 12B-24B models',
        rigSummary: 'Single RTX 4090 24GB on AM5 platform. Top tier for real-time conversational streaming, coding autocomplete, and local fine-tuning.',
        memoryGb: 24,
        bandwidthGbs: 1008,

        estimatedTdpWatts: 580,
        parts: [
          {
            category: 'GPU',
            name: 'NVIDIA GeForce RTX 4090 24GB',
            spec: '24GB GDDR6X, 1008 GB/s bandwidth, Ada Lovelace',
            condition: 'New / Like-New',
            price: 2000,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/s?k=RTX+4090+24GB',
            notes: 'Blistering 90+ tokens/sec stream rate on Mistral NeMo.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 7 7800X3D (8C / 16T)',
            spec: 'Zen 4 3D V-Cache',
            condition: 'New (Amazon)',
            price: 339,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BTZB7F88',
            notes: 'Top tier single-core performance.'
          },
          {
            category: 'Motherboard',
            name: 'MSI MAG B650 Tomahawk WiFi',
            spec: 'ATX B650 with heavy heatsinks',
            condition: 'New (Amazon)',
            price: 150,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHCCNSRH',
            notes: 'Sturdy PCIe x16 slot with steel armor to support heavy 4090.'
          },
          {
            category: 'RAM',
            name: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30',
            spec: '64GB DDR5 CL30',
            condition: 'New (Amazon)',
            price: 1300,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CGQ3KS8X',
            notes: 'High speed low latency memory.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Corsair RM1000x 1000W 80+ Gold (ATX 3.0)',
            spec: '1000W with native 12V-2x6 cable',
            condition: 'New (Amazon / B&H)',
            price: 160,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/dp/B0DJ1M9C62',
            notes: 'Direct 16-pin 12VHPWR cable prevents adapter melting issues.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Samsung 990 Pro 2TB NVMe SSD',
            spec: '7450 MB/s read speed',
            condition: 'New (Amazon)',
            price: 385,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
            notes: 'Top tier NVMe.'
          },
          {
            category: 'Case',
            name: 'Lian Li LANCOOL 216 RGB',
            spec: 'High-airflow ATX mid-tower with 2x 160mm ARGB fans & anti-sag clearance',
            condition: 'New (Amazon)',
            price: 103,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BN3SY5XW',
            notes: 'Anti-sag bracket supports 2.2kg RTX 4090.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Phantom Spirit 120 SE',
            spec: 'Dual tower air cooler',
            condition: 'New (Amazon)',
            price: 36,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0H714G7QL',
            notes: 'Silent and reliable.'
          }
        ]
      }
    ]
  },

  // -------------------------------------------------------------
  // 5. LLAMA 3.1 8B
  // -------------------------------------------------------------
  'llama-3.1-8b': {
    modelId: 'llama-3.1-8b',
    title: 'Llama 3.1 8B Instruct Starter Rigs',
    vramTarget: '8 - 12 GB VRAM (Single Budget GPU)',
    quantTarget: 'Q8_0 or FP16 (Full Precision)',
    speedTarget: speedOf('llama-3.1-8b'),
    tiers: [
      {
        id: 'tier-budget-used',
        name: 'Ultra-Budget Used RTX 3060 12GB',
        badge: 'Budget Complete PC',
        type: 'used',
        accentColor: '#10b981',
        headline: 'Run full Q8 8B models entirely in VRAM on a budget build',
        rigSummary: 'Pair a used RTX 3060 12GB with a refurbished office PC or budget AM4 kit. 12GB VRAM lets you fit Llama 3.1 8B at Q8_0 plus 16K context with zero offload.',
        memoryGb: 12,
        bandwidthGbs: 360,

        estimatedTdpWatts: 280,
        parts: [
          {
            category: 'GPU',
            name: 'NVIDIA GeForce RTX 3060 12GB',
            spec: '12GB GDDR6, 170W TDP, 360 GB/s bandwidth',
            condition: 'Used (eBay)',
            price: 350,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3060+12GB&LH_Sold=1&LH_Complete=1',
            notes: 'The cheapest card that can run 8B models at full Q8 precision completely in VRAM.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 5 3600 / 5500 (6C / 12T)',
            spec: '6-core Zen 2/3, 65W TDP',
            condition: 'Used / New (Amazon)',
            price: 93,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09VCJ171S',
            notes: 'Plenty of power for lightweight agent tasks.'
          },
          {
            category: 'Motherboard',
            name: 'Gigabyte A520M S2H / B450M',
            spec: 'Micro-ATX AM4 with PCIe x16 slot',
            condition: 'New (Amazon)',
            price: 78,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B08F7HPJ4F',
            notes: 'Basic, rock-solid budget board.'
          },
          {
            category: 'RAM',
            name: 'Silicon Power 16GB (2x8GB) DDR4-3200',
            spec: '16GB DDR4 dual channel',
            condition: 'New (Amazon)',
            price: 135,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B08QV1V17R',
            notes: 'Sufficient for 8B models.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Apevia Prestige 600W 80+ Gold (or EVGA 500W)',
            spec: '500-600W 80+ certified',
            condition: 'New (Amazon)',
            price: 52,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B07NWZQX1J',
            notes: 'More than enough for 280W system draw.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Kingston NV2 1TB NVMe M.2 SSD',
            spec: 'Up to 3500 MB/s read speed',
            condition: 'New (Amazon)',
            price: 160,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BBWH1R8H',
            notes: 'Holds OS and several 8B models.'
          },
          {
            category: 'Case',
            name: 'Zalman T6 or Cooler Master Q300L',
            spec: 'Compact micro-ATX case',
            condition: 'New (Amazon)',
            price: 50,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B07R2JBTDR',
            notes: 'Compact budget chassis.'
          },
          {
            category: 'Cooling',
            name: 'AMD Wraith Stealth Cooler',
            spec: 'Included with CPU',
            condition: 'Included',
            price: 0,
            merchant: 'Included',
            url: '#',
            notes: 'Stock AMD cooler.'
          }
        ]
      },
      {
        id: 'tier-balanced-mix',
        name: 'Used RTX 3080 10GB High-Speed Rig',
        badge: '100+ Tokens/sec Speed',
        type: 'balanced',
        accentColor: '#3b82f6',
        headline: '760 GB/s memory bandwidth for ultra-fast responses',
        rigSummary: 'Used RTX 3080 10GB card delivering 760 GB/s bandwidth. Token generation speeds exceed 100 tok/s on 8B models.',
        memoryGb: 10,
        bandwidthGbs: 760,

        estimatedTdpWatts: 420,
        parts: [
          {
            category: 'GPU',
            name: 'NVIDIA GeForce RTX 3080 10GB',
            spec: '10GB GDDR6X, 760 GB/s bandwidth, 320W TDP',
            condition: 'Used (eBay)',
            price: 450,
            merchant: 'eBay Sold',
            url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3080+10GB&LH_Sold=1&LH_Complete=1',
            notes: 'Incredible memory bandwidth for the price. 10GB runs 8B at Q6_K (7.8 GB) with ~8K context; Q8_0 (9.2 GB) does not fit once runtime overhead is counted.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 5 5600X (6C / 12T)',
            spec: '65W TDP, 3.7GHz base / 4.6GHz boost',
            condition: 'New (Amazon)',
            price: 127,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B08166SLDF',
            notes: 'Solid gaming & AI CPU.'
          },
          {
            category: 'Motherboard',
            name: 'MSI B550M PRO-VDH WiFi',
            spec: 'Micro-ATX with WiFi & reinforced PCIe 4.0',
            condition: 'New (Amazon)',
            price: 91,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B089D1YG11',
            notes: 'Durable motherboard.'
          },
          {
            category: 'RAM',
            name: 'Corsair Vengeance LPX 32GB (2x16GB) DDR4-3200',
            spec: '32GB DDR4 dual channel',
            condition: 'New (Amazon)',
            price: 250,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B07RW6Z692',
            notes: '32GB system memory.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'Thermaltake Toughpower GT 750W 80+ Gold (ATX 3.1)',
            spec: '750W 80+ Gold ATX 3.1 with native PCIe 5.1 connector',
            condition: 'New (Amazon)',
            price: 85,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0DJ6BM9X8',
            notes: 'Powers 320W RTX 3080 with ease.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Crucial P3 Plus 1TB NVMe M.2 SSD',
            spec: 'Up to 5000 MB/s',
            condition: 'New (Amazon)',
            price: 270,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B25NXWC7',
            notes: 'Fast storage.'
          },
          {
            category: 'Case',
            name: 'Cooler Master Elite 301 Lite Micro-ATX',
            spec: 'High-airflow micro-ATX case, 365mm GPU clearance',
            condition: 'New (Amazon)',
            price: 50,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0D7N5WPF3',
            notes: 'Front mesh airflow.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Assassin X 120 Refined SE',
            spec: '4-heatpipe single-tower CPU air cooler',
            condition: 'New (Amazon)',
            price: 18,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09LHBFPJ6',
            notes: 'Keeps CPU quiet.'
          }
        ]
      },
      {
        id: 'tier-best-new',
        name: 'New RTX 4060 Ti 16GB Modern AM5 Rig',
        badge: 'Future-Proof 16GB',
        type: 'new',
        accentColor: '#8b5cf6',
        headline: 'Modern 16GB VRAM on AM5: run 8B today, 14B tomorrow',
        rigSummary: 'Brand new RTX 4060 Ti 16GB on AM5 platform. Extra VRAM headroom allows running 14B models or 64K context windows without hardware bottlenecks.',
        memoryGb: 16,
        bandwidthGbs: 288,

        estimatedTdpWatts: 260,
        parts: [
          {
            category: 'GPU',
            name: 'NVIDIA GeForce RTX 4060 Ti 16GB',
            spec: '16GB GDDR6, 165W TDP, Ada Lovelace architecture',
            condition: 'New (Amazon / B&H)',
            price: 500,
            merchant: 'Amazon / B&H',
            url: 'https://www.amazon.com/s?k=RTX+4060+Ti+16GB',
            notes: '16GB VRAM allows running Llama 8B unquantized FP16 with 64K context.'
          },
          {
            category: 'CPU',
            name: 'AMD Ryzen 5 7600 (6C / 12T, AM5)',
            spec: 'Zen 4, 65W TDP, PCIe 5.0',
            condition: 'New (Amazon)',
            price: 246,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BMQJWBDM',
            notes: 'AM5 platform supported through 2027+.'
          },
          {
            category: 'Motherboard',
            name: 'MSI PRO B650M-A WiFi',
            spec: 'Micro-ATX AM5 with WiFi 6E & 2.5G LAN',
            condition: 'New (Amazon)',
            price: 167,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0BHBZRW66',
            notes: 'High quality power delivery.'
          },
          {
            category: 'RAM',
            name: 'Corsair Vengeance 32GB (2x16GB) DDR5-6000',
            spec: '32GB DDR5-6000 kit',
            condition: 'New (Amazon)',
            price: 811,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0C3RYHZJQ',
            notes: 'Fast DDR5 memory.'
          },
          {
            category: 'Power Supply (PSU)',
            name: 'MSI MAG A650GLS 650W 80+ Gold (ATX 3.1)',
            spec: '650W 80+ Gold fully modular ATX 3.1 / PCIe 5.1',
            condition: 'New (Amazon)',
            price: 80,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0FF7RW48D',
            notes: 'Silent zero-RPM fan mode under low loads.'
          },
          {
            category: 'Storage (SSD)',
            name: 'Crucial T500 1TB NVMe M.2 SSD',
            spec: 'PCIe 4.0 up to 7300 MB/s',
            condition: 'New (Amazon)',
            price: 299,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0CK39YR9V',
            notes: 'Lightning fast model loading.'
          },
          {
            category: 'Case',
            name: 'Lian Li LANCOOL 205M Mesh',
            spec: 'Compact micro-ATX chassis with mesh front',
            condition: 'New (Amazon)',
            price: 95,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B0B5TG9BP1',
            notes: 'Premium build quality and clean cable management.'
          },
          {
            category: 'Cooling',
            name: 'Thermalright Assassin King 120 SE',
            spec: 'Single tower 5-heatpipe cooler',
            condition: 'New (Amazon)',
            price: 18,
            merchant: 'Amazon',
            url: 'https://www.amazon.com/dp/B09YY5LQV9',
            notes: 'Near silent operation.'
          }
        ]
      }
    ]
  }
};

// Compute per-tier bandwidth-bound speed estimate for the fitted quant (null if tier does not fit or is RAM offload)
function assignTierSpeed(model, tier) {
  const fit = tier.fit;
  if (!fit || fit.status === 'none' || tier.bandwidthGbs === null) {
    tier.speed = null;
    tier.speedLine = null;
    return;
  }
  const fittedQuant = model.quants.find(q => q.name.split(' ')[0] === fit.quant);
  const speed = estimateSpeedToks(model, fittedQuant, tier.bandwidthGbs);
  tier.speed = speed;
  tier.speedLine = formatTierSpeedLine(fit.quant, speed);
}

// Every tier records whether its model fits (status 'fits' | 'reduced' | 'none'); see utils/tierFit.js
for (const [modelId, sheet] of Object.entries(BUILDS_DATA)) {
  const model = MODELS_DATA.find(m => m.id === modelId);
  for (const tier of sheet.tiers) {
    tier.fit = tierFit(model, tier);
    assignTierSpeed(model, tier);
  }
}

// Hardware tier templates for newly added hardware categories:
// 1. RTX PRO 6000 Blackwell workstation (96GB discrete)
export const TIER_RTX_PRO_6000 = {
  id: 'tier-rtx-pro-6000',
  name: 'RTX PRO 6000 Blackwell Workstation',
  badge: '96GB Workstation',
  type: 'new',
  accentColor: '#8b5cf6',
  headline: 'Single-card 96GB GDDR7 workstation with 1,792 GB/s memory bandwidth',
  rigSummary: 'Single NVIDIA RTX PRO 6000 Blackwell 96GB card in a high-end AM5 workstation. 1,792 GB/s ECC memory bandwidth runs huge models without multi-GPU tensor-parallel complexity.',
  memoryGb: 96,
  bandwidthGbs: 1792,
  estimatedTdpWatts: 820,
  parts: [
    {
      category: 'GPU',
      name: 'NVIDIA RTX PRO 6000 Blackwell (96GB)',
      spec: '96GB GDDR7 ECC, 1792 GB/s bandwidth, 600W TDP',
      condition: 'New (Enterprise)',
      price: 15600,
      merchant: 'eBay / Enterprise',
      url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+PRO+6000+Blackwell+96GB&LH_Sold=1&LH_Complete=1',
      notes: '96GB GDDR7 ECC on a single card with 1,792 GB/s bandwidth.'
    },
    {
      category: 'CPU',
      name: 'AMD Ryzen 7 7700X (8C / 16T, AM5)',
      spec: '105W TDP, 4.5GHz base / 5.4GHz boost, PCIe 5.0 lanes',
      condition: 'New (Amazon)',
      price: 235,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BBHHT8LY',
      notes: 'Fast prompt ingestion and tensor preparation.'
    },
    {
      category: 'Motherboard',
      name: 'ASUS ProArt X870E-CREATOR WiFi',
      spec: 'PCIe 5.0 x16 slot with robust VRM and workstation connectivity',
      condition: 'New (Amazon)',
      price: 550,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0DF123GCV',
      notes: 'Workstation motherboard with 10G LAN and heavy-duty PCIe slots for high-power GPUs.'
    },
    {
      category: 'RAM',
      name: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30',
      spec: 'DDR5-6000 low latency',
      condition: 'New (Amazon)',
      price: 1300,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0CGQ3KS8X',
      notes: 'Fast 64GB DDR5 memory allows loading large models and managing system buffers.'
    },
    {
      category: 'Power Supply (PSU)',
      name: 'Corsair RM1200e (2025) 1200W 80+ Gold (ATX 3.1)',
      spec: '1200W ATX 3.1 / PCIe 5.1 compliant, fully modular with 12V-2x6 cable',
      condition: 'New (Amazon)',
      price: 228,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0F1N7B8PC',
      notes: '1200W ATX 3.0 power supply sized for the 600W card plus system transients.'
    },
    {
      category: 'Storage (SSD)',
      name: 'Samsung 990 Pro 2TB NVMe PCIe 4.0',
      spec: 'Up to 7450 MB/s read speed',
      condition: 'New (Amazon)',
      price: 385,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
      notes: 'Rapid checkpoint swapping and weights load time.'
    },
    {
      category: 'Case',
      name: 'Lian Li O11 Dynamic EVO XL',
      spec: 'Massive dual-chamber airflow chassis with multi-GPU clearance',
      condition: 'New (Amazon)',
      price: 245,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0CHM7L2V7',
      notes: 'Spacious high-airflow chassis accommodates thick 600W workstation cards with direct fan cooling.'
    },
    {
      category: 'Cooling & Fans',
      name: 'Arctic Liquid Freezer III 360 AIO + 3x P12 PWM Max Fans',
      spec: '360mm AIO water cooler + high static pressure fans',
      condition: 'New (Amazon)',
      price: 85,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/s?k=Arctic+Liquid+Freezer+III+360',
      notes: 'Keeps CPU whisper silent while leaving full airflow channel open for the GPU.'
    }
  ]
};

// 2. AMD Ryzen AI Max+ 395 Mini PC / Strix Halo (128GB unified, 96GB usable)
export const TIER_STRIX_HALO = {
  id: 'tier-strix-halo',
  name: 'AMD Ryzen AI Max+ 395 (Strix Halo 128GB)',
  badge: 'Cheapest 96GB Fit',
  type: 'new',
  accentColor: '#10b981',
  headline: 'Affordable 96GB usable unified memory in an ultra-low-power mini PC',
  rigSummary: 'Complete Strix Halo mini PC with 128GB shared LPDDR5X-8000 memory (up to 96GB assigned to GPU). The most affordable way to fit 96GB-class models in a whisper-quiet 120W chassis.',
  memoryGb: 96,
  bandwidthGbs: 256,
  estimatedTdpWatts: 120,
  parts: [
    {
      category: 'Compute Unit',
      name: 'AMD Ryzen AI Max+ 395 Mini PC (128GB)',
      spec: '16C/32T Zen 5, Radeon 8060S (40 CUs), 128GB unified LPDDR5X-8000 (96GB usable), 256 GB/s',
      condition: 'New',
      price: 3200,
      merchant: 'eBay / Retail',
      url: 'https://www.ebay.com/sch/i.html?_nkw=Ryzen+AI+Max++395+128GB&LH_Sold=1&LH_Complete=1',
      notes: 'Complete mini PC. Up to 96GB allocated to GPU. 256 GB/s memory bandwidth.'
    },
    {
      category: 'Internal Storage',
      name: '1TB NVMe PCIe 4.0 SSD',
      spec: 'Integrated M.2 NVMe storage',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Included with mini PC configuration.'
    },
    {
      category: 'Power & Cooling',
      name: 'Integrated Compact Power Supply & Cooling',
      spec: '120W max system power draw',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Whisper-quiet low-power operation.'
    }
  ]
};

// 3. Apple Mac Studio M3 Ultra (96GB unified, 72GB usable)
export const TIER_MAC_M3_ULTRA = {
  id: 'tier-mac-m3-ultra',
  name: 'Apple Mac Studio M3 Ultra (96GB Unified)',
  badge: '72GB Unified / Pure Silence',
  type: 'new',
  accentColor: '#8b5cf6',
  headline: 'Modern M3 Ultra turnkey desktop with 72GB usable memory at 819 GB/s',
  rigSummary: 'Apple Mac Studio M3 Ultra with 96GB unified memory (72GB usable). High 819 GB/s unified memory bandwidth runs large models natively in pure silence.',
  memoryGb: 72,
  bandwidthGbs: 819,
  estimatedTdpWatts: 220,
  parts: [
    {
      category: 'Compute Unit',
      name: 'Apple Mac Studio M3 Ultra (96GB)',
      spec: '28-core CPU, 76-core GPU, 96GB unified memory (72GB usable), 819 GB/s',
      condition: 'Used / Refurbished',
      price: 4400,
      merchant: 'eBay / Apple',
      url: 'https://www.ebay.com/sch/i.html?_nkw=Mac+Studio+M3+Ultra+96GB&LH_Sold=1&LH_Complete=1',
      notes: '72GB usable unified memory with 819 GB/s bandwidth. Whisper quiet desktop operation.'
    },
    {
      category: 'Internal Storage',
      name: '1TB Ultra-Fast Internal SSD',
      spec: 'Integrated with SOC',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Included in base configuration.'
    },
    {
      category: 'Power & Acoustics',
      name: 'Internal Silent Power Supply',
      spec: 'Integrated, whisper-quiet thermal system',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Acoustic subsystem operates near silent under load.'
    }
  ]
};

// 3b. Apple Mac Studio M5 Ultra (256GB unified, 192GB usable)
export const TIER_MAC_M5_ULTRA_256 = {
  id: 'tier-mac-m5-ultra-256',
  name: 'Apple Mac Studio M5 Ultra (256GB Unified)',
  badge: '192GB Unified',
  type: 'new',
  accentColor: '#8b5cf6',
  headline: 'Modern M5 Ultra turnkey desktop with 192GB usable memory at 1.2 TB/s',
  rigSummary: 'Apple Mac Studio M5 Ultra with 256GB unified memory (192GB usable). High 1,200 GB/s unified memory bandwidth runs large models natively in pure silence.',
  memoryGb: 192,
  bandwidthGbs: 1200,
  estimatedTdpWatts: 220,
  parts: [
    {
      category: 'Compute Unit',
      name: 'Apple Mac Studio M5 Ultra (256GB)',
      spec: '30-core CPU, 64-core GPU, 256GB unified memory (192GB usable), 1200 GB/s',
      condition: 'New',
      price: 9499,
      merchant: 'Apple',
      url: 'https://www.apple.com/shop/buy-mac/mac-studio',
      notes: '192GB usable unified memory with 1,200 GB/s bandwidth. Whisper quiet desktop operation.'
    },
    {
      category: 'Internal Storage',
      name: '1TB Ultra-Fast Internal SSD',
      spec: 'Integrated with SOC',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Included in base configuration.'
    },
    {
      category: 'Power & Acoustics',
      name: 'Internal Silent Power Supply',
      spec: 'Integrated, whisper-quiet thermal system',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Acoustic subsystem operates near silent under load.'
    }
  ]
};

// 3c. Apple Mac Studio M5 Ultra (512GB unified, 384GB usable)
export const TIER_MAC_M5_ULTRA_512 = {
  id: 'tier-mac-m5-ultra-512',
  name: 'Apple Mac Studio M5 Ultra (512GB Unified)',
  badge: '384GB Unified',
  type: 'new',
  accentColor: '#8b5cf6',
  headline: 'Flagship M5 Ultra turnkey desktop with 384GB usable memory at 1.2 TB/s',
  rigSummary: 'Apple Mac Studio M5 Ultra with 512GB unified memory (384GB usable). High 1,200 GB/s unified memory bandwidth runs 671B models at Q3_K_M natively in pure silence.',
  memoryGb: 384,
  bandwidthGbs: 1200,
  estimatedTdpWatts: 220,
  parts: [
    {
      category: 'Compute Unit',
      name: 'Apple Mac Studio M5 Ultra (512GB)',
      spec: '36-core CPU, 80-core GPU, 512GB unified memory (384GB usable), 1200 GB/s',
      condition: 'New',
      price: 22299,
      merchant: 'Apple',
      url: 'https://www.apple.com/shop/buy-mac/mac-studio',
      notes: '384GB usable unified memory with 1,200 GB/s bandwidth. Whisper quiet desktop operation.'
    },
    {
      category: 'Internal Storage',
      name: '1TB Ultra-Fast Internal SSD',
      spec: 'Integrated with SOC',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Included in base configuration.'
    },
    {
      category: 'Power & Acoustics',
      name: 'Internal Silent Power Supply',
      spec: 'Integrated, whisper-quiet thermal system',
      condition: 'Included',
      price: 0,
      merchant: 'Included',
      url: '#',
      notes: 'Acoustic subsystem operates near silent under load.'
    }
  ]
};

// 4. RTX 5090 32GB single-card tier
export const TIER_RTX_5090 = {
  id: 'tier-rtx-5090',
  name: 'Single RTX 5090 32GB Flagship Rig',
  badge: '32GB Blackwell Flagship',
  type: 'new',
  accentColor: '#8b5cf6',
  headline: 'Peak 32GB single-card local AI with 1,792 GB/s memory bandwidth',
  rigSummary: 'Single NVIDIA RTX 5090 32GB on modern AM5 platform. 1,792 GB/s GDDR7 bandwidth runs mid-size models with higher quant and extended context on one card. (Alternative: AMD Radeon AI PRO R9700 32GB offers 32GB VRAM in a dual-slot blower for less, at 640 GB/s without CUDA).',
  memoryGb: 32,
  bandwidthGbs: 1792,
  estimatedTdpWatts: 720,
  parts: [
    {
      category: 'GPU',
      name: 'NVIDIA GeForce RTX 5090 32GB',
      spec: '32GB GDDR7, 1792 GB/s bandwidth, 575W TDP',
      condition: 'New',
      price: 6800,
      merchant: 'eBay / Retail',
      url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+5090+32GB&LH_Sold=1&LH_Complete=1',
      notes: 'Fastest 32GB consumer card for local AI with 1,792 GB/s memory bandwidth. (Alternative: AMD Radeon AI PRO R9700 32GB offers 32GB VRAM in a dual-slot blower for less, at 640 GB/s without CUDA).'
    },
    {
      category: 'CPU',
      name: 'AMD Ryzen 7 7800X3D (8C / 16T)',
      spec: 'Zen 4 3D V-Cache, 120W TDP',
      condition: 'New (Amazon)',
      price: 339,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BTZB7F88',
      notes: 'Top tier single-core performance.'
    },
    {
      category: 'Motherboard',
      name: 'MSI MAG B650 Tomahawk WiFi',
      spec: 'ATX B650 with heavy heatsinks and steel-reinforced PCIe slot',
      condition: 'New (Amazon)',
      price: 150,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BHCCNSRH',
      notes: 'Heavy-duty steel-armored PCIe slot supports thick, heavy modern flagship GPUs.'
    },
    {
      category: 'RAM',
      name: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30',
      spec: '64GB DDR5 CL30',
      condition: 'New (Amazon)',
      price: 1300,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0CGQ3KS8X',
      notes: 'High speed low latency memory.'
    },
    {
      category: 'Power Supply (PSU)',
      name: 'Corsair RM1000x 1000W 80+ Gold (ATX 3.0)',
      spec: '1000W with native 12V-2x6 cable, ATX 3.0',
      condition: 'New (Amazon / B&H)',
      price: 160,
      merchant: 'Amazon / B&H',
      url: 'https://www.amazon.com/dp/B0DJ1M9C62',
      notes: '1000W ATX 3.0 PSU with native 12V-2x6 power cable sized for 575W card transients.'
    },
    {
      category: 'Storage (SSD)',
      name: 'Samsung 990 Pro 2TB NVMe SSD',
      spec: '7450 MB/s read speed',
      condition: 'New (Amazon)',
      price: 385,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
      notes: 'Top tier NVMe.'
    },
    {
      category: 'Case',
      name: 'Lian Li LANCOOL 216 RGB',
      spec: 'High-airflow ATX mid-tower with 2x 160mm ARGB fans & anti-sag clearance',
      condition: 'New (Amazon)',
      price: 103,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BN3SY5XW',
      notes: 'Anti-sag bracket supports heavy flagship card.'
    },
    {
      category: 'Cooling',
      name: 'Thermalright Phantom Spirit 120 SE',
      spec: 'Dual tower air cooler',
      condition: 'New (Amazon)',
      price: 36,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0H714G7QL',
      notes: 'Silent and reliable.'
    }
  ]
};

// 5. 192GB System RAM Offload Rig (AM5 + RTX 3090)
export const TIER_RAM_OFFLOAD = {
  id: 'tier-ram-offload',
  name: '192GB System RAM Offload Rig (AM5 + RTX 3090)',
  badge: 'RAM Offload',
  type: 'balanced',
  accentColor: '#3b82f6',
  headline: 'Run colossal 671B MoE weights from 192GB DDR5 system RAM with RTX 3090 partial offload',
  rigSummary: '192GB System RAM Offload Rig (AM5 + RTX 3090) with 192 GB of DDR5 system RAM used for CPU offload, plus an RTX 3090 24 GB as partial-offload acceleration (a speed bonus, not added to model capacity). Most layers are computed from system RAM, so expect single-digit tokens per second, roughly 3 to 8 tok/s on this class of rig (estimate), versus the far higher speeds of a GPU-resident fit.',
  memoryGb: 192,
  bandwidthGbs: null,
  estimatedTdpWatts: 450,
  parts: [
    {
      category: 'GPU',
      name: '1x NVIDIA GeForce RTX 3090 24GB',
      spec: '24GB GDDR6X, 936 GB/s bandwidth (partial layer & KV/prompt offload accelerator)',
      condition: 'Used (eBay)',
      price: 800,
      merchant: 'eBay Sold',
      url: 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1',
      notes: 'Holds shared attention/shared layers and accelerates prompt processing; the 192GB system RAM pool holds the full MoE weights.'
    },
    {
      category: 'CPU',
      name: 'AMD Ryzen 9 9950X (16C / 32T, AM5)',
      spec: '170W TDP, 4.3GHz base / 5.7GHz boost, 16 Zen 5 cores with AVX-512',
      condition: 'New (B&H / Amazon)',
      price: 500,
      merchant: 'B&H / Amazon',
      url: 'https://www.bhphotovideo.com/c/product/1834127-REG/amd_100_100001277wof_ryzen_9_9950x.html',
      notes: '16 Zen 5 cores and dual-CCD memory bandwidth drive CPU-side MoE expert evaluation during llama.cpp system-RAM offload.'
    },
    {
      category: 'Motherboard',
      name: 'ASUS ProArt X870E-CREATOR WiFi',
      spec: '4x DDR5 DIMM slots supporting up to 192GB (4x48GB), PCIe 5.0 x16',
      condition: 'New (Amazon)',
      price: 550,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0DF123GCV',
      notes: 'Workstation motherboard with 4 DDR5 DIMM slots supporting 192GB (4x48GB) non-binary memory configurations.'
    },
    {
      category: 'RAM',
      name: 'NEMIX RAM 192GB (4x48GB) DDR5-5200 CL44',
      spec: '192GB (4x48GB) DDR5-5200 Non-ECC UDIMM matched 4-DIMM kit',
      condition: 'New (Amazon)',
      price: 4997,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0GVPY34J5',
      notes: '192GB system RAM pool holds colossal MoE weights in memory (such as IQ1_S at ~184GB-186GB on 671B models, or Q2_K/Q3_K on 400B models) with room for OS and KV cache. DDR5 prices are highly volatile in late 2026 and this reflects the kit\'s current street price.'
    },
    {
      category: 'Power Supply (PSU)',
      name: 'Corsair RM1200e (2025) 1200W 80+ Gold (ATX 3.1)',
      spec: '1200W ATX 3.1 / PCIe 5.1 compliant, fully modular with 12V-2x6 cable',
      condition: 'New (Amazon)',
      price: 228,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0F1N7B8PC',
      notes: 'Ample headroom for 170W CPU + 350W RTX 3090 and future multi-GPU expansion.'
    },
    {
      category: 'Storage (SSD)',
      name: 'Samsung 990 Pro 2TB NVMe PCIe 4.0',
      spec: 'Up to 7450 MB/s read speed',
      condition: 'New (Amazon)',
      price: 385,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0BHJJ9Y77',
      notes: 'Fast sequential read speeds for loading 140GB+ GGUF shards into system RAM.'
    },
    {
      category: 'Case',
      name: 'Lian Li O11 Dynamic EVO XL',
      spec: 'Massive dual-chamber airflow chassis with multi-GPU clearance',
      condition: 'New (Amazon)',
      price: 245,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/dp/B0CHM7L2V7',
      notes: 'Spacious high-airflow workstation chassis.'
    },
    {
      category: 'Cooling & Fans',
      name: 'Arctic Liquid Freezer III 360 AIO + 3x P12 PWM Max Fans',
      spec: '360mm AIO water cooler + high static pressure fans',
      condition: 'New (Amazon)',
      price: 85,
      merchant: 'Amazon',
      url: 'https://www.amazon.com/s?k=Arctic+Liquid+Freezer+III+360',
      notes: '360mm liquid cooler keeps the 16-core Ryzen 9 under sustained all-core CPU inference loads.'
    }
  ]
};

// Notes copied from a template that describe the template's own model (sizes like "70B" or
// "42GB model", or model names) are wrong on another model's sheet
const MODEL_SPECIFIC_NOTE = /\b\d+(\.\d+)?B\b|\d+\s?GB model|model files|Llama|Mistral|NeMo|Qwen|DeepSeek|Gemma|Phi\b/i;
const isGpuPart = (part) => /GPU|Compute Unit/i.test(part.category);
const isStoragePart = (part) => /Storage/i.test(part.category);
const GENERIC_BADGES = { used: 'Best Value', balanced: 'Balanced Pick', new: 'Premium Pick' };

// Synthesize build sheets for every other model in MODELS_DATA from the closest hand-written
// template, with the model-specific text (headline, summary, GPU and storage notes) computed
// from the model's own quant sizes
for (const model of MODELS_DATA) {
  if (BUILDS_DATA[model.id]) continue;

  // Templates from smallest to largest; deepseek-r1-70b's top tier is a 128GB Mac Studio
  const templates = ['llama-3.1-8b', 'mistral-nemo-12b', 'llama-3.3-70b', 'deepseek-r1-70b'];
  let templateIdx;
  if (model.recommendedVram >= 64) templateIdx = 3;
  else if (model.recommendedVram >= 40) templateIdx = 2;
  else if (model.recommendedVram >= 14) templateIdx = 1;
  else templateIdx = 0;
  // Step up to a larger template if the model fits none of this one's tiers
  const fitsAnyTier = (id) => BUILDS_DATA[id].tiers.some(t => tierFit(model, t).status !== 'none');
  while (templateIdx < templates.length - 1 && !fitsAnyTier(templates[templateIdx])) templateIdx++;
  const baseTemplateId = templates[templateIdx];

  const tiers = JSON.parse(JSON.stringify(BUILDS_DATA[baseTemplateId].tiers));

  // Add new hardware tiers where they change the answer:
  if (model.id === 'qwen-3-235b-a22b') {
    // Qwen 3 235B: Offer Strix Halo mini PC where it is the cheapest fit at Q2_K (replaces non-fitting M2 Mac tier)
    tiers[2] = JSON.parse(JSON.stringify(TIER_STRIX_HALO));
  } else {
    // Large models whose recommended quant needs > 48GB and <= 95GB
    const recQuant = model.quants.find(q => q.recommended) || model.quants[model.quants.length - 1];
    if (recQuant.vram > 48 && recQuant.vram <= 95) {
      // Strix Halo tier (96GB unified, 75% of 128GB) - cheapest fitting rig for all four
      tiers.push(JSON.parse(JSON.stringify(TIER_STRIX_HALO)));
      // Mac Studio M3 Ultra tier (72GB usable) when it fits and the sheet does not already have one
      const perK = model.contextCostPer8k / 8;
      if (recQuant.vram + perK * 8 <= 71 && !tiers.some(t => t.parts?.[0]?.name === 'Apple Mac Studio M3 Ultra (96GB)')) {
        tiers.push(JSON.parse(JSON.stringify(TIER_MAC_M3_ULTRA)));
      }
      // RTX PRO 6000 workstation tier (96GB discrete)
      tiers.push(JSON.parse(JSON.stringify(TIER_RTX_PRO_6000)));
    }

    // Mid-size models (roughly 20B-40B class): add single-card 32GB RTX 5090 tier (excluding command-r-35b due to 10.7GB/8K context cost)
    const paramCount = model.totalParamsB || parseFloat(model.parameters);
    if (paramCount >= 20 && paramCount <= 40 && model.id !== 'command-r-35b') {
      tiers.push(JSON.parse(JSON.stringify(TIER_RTX_5090)));
    }
  }

  // System-RAM offload tier: add only when the model fits NO other tier in this sheet
  // and its smallest quant plus 8K context fits TIER_RAM_OFFLOAD
  if (tiers.every(t => tierFit(model, t).status === 'none') && tierFit(model, TIER_RAM_OFFLOAD).status !== 'none') {
    tiers.push(JSON.parse(JSON.stringify(TIER_RAM_OFFLOAD)));
  }

  // Apple Mac Studio M5 Ultra tiers (256GB and 512GB): add both tiers to sheets of models
  // whose smallest listed quant is over 95GB (offload tier eligibility was evaluated above so it remains).
  const smallestQuantVram = Math.min(...model.quants.map(q => q.vram));
  if (smallestQuantVram > 95) {
    tiers.push(JSON.parse(JSON.stringify(TIER_MAC_M5_ULTRA_256)));
    tiers.push(JSON.parse(JSON.stringify(TIER_MAC_M5_ULTRA_512)));
  }

  for (const tier of tiers) {
    const fit = tierFit(model, tier);
    tier.fit = fit;
    assignTierSpeed(model, tier);
    tier.name = tier.name.replace(/ (Reasoning|Coding) Rig$/, ' Rig');
    tier.headline = fitHeadline(model, fit);
    if (tier.id === 'tier-ram-offload') {
      tier.rigSummary = `${tier.name} with ${tier.memoryGb} GB of DDR5 system RAM used for CPU offload, plus an RTX 3090 24 GB for partial-offload acceleration (a speed bonus, not added to model capacity). ${fitDetail(model, fit)} Most layers are computed from system RAM, so expect single-digit tokens per second, roughly 3 to 8 tok/s on this class of rig (estimate), versus the far higher speeds of a GPU-resident fit.`;
    } else {
      tier.rigSummary = `${tier.name} with ${tier.memoryGb} GB of usable GPU memory. ${fitDetail(model, fit)}`;
    }
    if (tier.id === 'tier-rtx-5090') {
      tier.rigSummary += ' (Alternative: AMD Radeon AI PRO R9700 32GB offers 32GB VRAM in a dual-slot blower for less, at 640 GB/s without CUDA).';
    }
    // Template badges make claims about the template's model ("Unquantized FP16", "100+ Tokens/sec")
    const newTierBadges = {
      'tier-rtx-pro-6000': '96GB Workstation',
      'tier-strix-halo': 'Cheapest 96GB Fit',
      'tier-mac-m3-ultra': '72GB Unified',
      'tier-mac-m5-ultra-256': '192GB Unified',
      'tier-mac-m5-ultra-512': '384GB Unified',
      'tier-rtx-5090': '32GB Flagship',
      'tier-ram-offload': 'RAM Offload'
    };
    tier.badge = fit.status === 'none' ? "Won't Fit This Model" : (newTierBadges[tier.id] || GENERIC_BADGES[tier.type]);

    for (const part of tier.parts) {
      if (isGpuPart(part)) {
        if (tier.id === 'tier-rtx-5090') {
          part.notes = `${fitDetail(model, fit)} (Alternative: AMD Radeon AI PRO R9700 32GB offers 32GB VRAM in a dual-slot blower for less, at 640 GB/s without CUDA).`;
        } else if (tier.id === 'tier-ram-offload') {
          part.notes = `${fitDetail(model, fit)} Weights live in 192 GB system RAM; the RTX 3090 24 GB accelerates prompt processing and offloaded layers (expect ~3 to 8 tok/s estimate).`;
        } else {
          part.notes = fitDetail(model, fit);
        }
      } else if (isStoragePart(part) && fit.quant) {
        part.notes = `${model.name} at ${fit.quant} is about ${Math.ceil(fit.quantVram)} GB on disk.`;
      } else if (part.notes && MODEL_SPECIFIC_NOTE.test(part.notes)) {
        delete part.notes;
      }
    }
  }

  BUILDS_DATA[model.id] = {
    modelId: model.id,
    title: `${model.name} Inference Rigs`,
    vramTarget: `${model.recommendedVram} GB VRAM (${model.minVram}GB Min)`,
    quantTarget: model.sweetSpotQuant,
    speedTarget: model.typicalSpeedDual3090,
    tiers
  };
}
