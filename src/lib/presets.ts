import type { AutorouteConfig, BoardEdgeCuts } from '../types/pcb.ts';

export const EDGE_CUT_PRESETS: {
  id: string;
  label: string;
  edgeCuts: BoardEdgeCuts;
}[] = [
  {
    id: 'zynq-carrier',
    label: 'Zynq Carrier (130 × 90 mm)',
    edgeCuts: {
      presetName: 'Zynq Carrier',
      shape: 'rounded_rect',
      widthMm: 130,
      heightMm: 90,
      cornerRadiusMm: 3,
      layers: 6,
      thicknessMm: 1.6,
      copperWeightOz: 1,
      solderMask: 'midnight',
      mountingHoles: [
        { id: 'mh-1', x: 5, y: 5, drillMm: 3.2, padMm: 6.0 },
        { id: 'mh-2', x: 125, y: 5, drillMm: 3.2, padMm: 6.0 },
        { id: 'mh-3', x: 5, y: 85, drillMm: 3.2, padMm: 6.0 },
        { id: 'mh-4', x: 125, y: 85, drillMm: 3.2, padMm: 6.0 },
      ],
    },
  },
  {
    id: 'eurocard',
    label: 'Eurocard Lab (100 × 80 mm)',
    edgeCuts: {
      presetName: 'Eurocard Lab',
      shape: 'rounded_rect',
      widthMm: 100,
      heightMm: 80,
      cornerRadiusMm: 2.5,
      layers: 4,
      thicknessMm: 1.6,
      copperWeightOz: 1,
      solderMask: 'sage',
      mountingHoles: [
        { id: 'mh-1', x: 4.5, y: 4.5, drillMm: 3.2, padMm: 5.8 },
        { id: 'mh-2', x: 95.5, y: 4.5, drillMm: 3.2, padMm: 5.8 },
        { id: 'mh-3', x: 4.5, y: 75.5, drillMm: 3.2, padMm: 5.8 },
        { id: 'mh-4', x: 95.5, y: 75.5, drillMm: 3.2, padMm: 5.8 },
      ],
    },
  },
  {
    id: 'pi-hat',
    label: 'Pi HAT Standard (65 × 56 mm)',
    edgeCuts: {
      presetName: 'Pi HAT Standard',
      shape: 'rounded_rect',
      widthMm: 65,
      heightMm: 56,
      cornerRadiusMm: 3,
      layers: 4,
      thicknessMm: 1.6,
      copperWeightOz: 1,
      solderMask: 'lavender',
      mountingHoles: [
        { id: 'mh-1', x: 3.5, y: 3.5, drillMm: 2.75, padMm: 5.2 },
        { id: 'mh-2', x: 61.5, y: 3.5, drillMm: 2.75, padMm: 5.2 },
        { id: 'mh-3', x: 3.5, y: 52.5, drillMm: 2.75, padMm: 5.2 },
        { id: 'mh-4', x: 61.5, y: 52.5, drillMm: 2.75, padMm: 5.2 },
      ],
    },
  },
  {
    id: 'compact-iot',
    label: 'Compact Sensor Node (55 × 40 mm)',
    edgeCuts: {
      presetName: 'Compact Sensor Node',
      shape: 'rounded_rect',
      widthMm: 55,
      heightMm: 40,
      cornerRadiusMm: 2,
      layers: 2,
      thicknessMm: 1.6,
      copperWeightOz: 1,
      solderMask: 'ivory',
      mountingHoles: [
        { id: 'mh-1', x: 3.5, y: 3.5, drillMm: 2.2, padMm: 4.4 },
        { id: 'mh-2', x: 51.5, y: 3.5, drillMm: 2.2, padMm: 4.4 },
        { id: 'mh-3', x: 3.5, y: 36.5, drillMm: 2.2, padMm: 4.4 },
        { id: 'mh-4', x: 51.5, y: 36.5, drillMm: 2.2, padMm: 4.4 },
      ],
    },
  },
];

export const AUTOROUTE_ENGINES: {
  id: AutorouteConfig['engine'];
  name: string;
  summary: string;
}[] = [
  {
    id: 'astar-lee',
    name: 'A* Lee-Maze Grid Router',
    summary: '45° octilinear paths with pad clearance and multi-layer via weighting',
  },
  {
    id: 'push-shove',
    name: 'Push & Shove Rip-Up Router',
    summary: 'Iterative channel spreading and congestion relief across copper layers',
  },
  {
    id: 'fanout-diff',
    name: 'Fan-Out & Diff-Pair Router',
    summary: 'High-speed bus prioritization with serpentine length matching',
  },
];

export const DEFAULT_AUTOROUTE_CONFIG: AutorouteConfig = {
  engine: 'astar-lee',
  trackWidthMm: 0.2,
  clearanceMm: 0.15,
  viaDrillMm: 0.3,
  viaDiameterMm: 0.6,
  diffPairGapMm: 0.15,
  prefer45Deg: true,
  ripUpIterations: 3,
};

export const PROMPT_TEMPLATES = [
  {
    title: 'Zynq SoM Carrier + 18-bit ADC AFE',
    prompt:
      'Design a 6-layer Zynq-7020 SoM carrier board with an AD8065 analog front-end, LTC2387-18 SAR ADC, PCA9306 I2C level translator, GbE RJ45, USB-C debug, and SMA RF inputs.',
  },
  {
    title: 'ESP32-S3 Environmental Sensor Controller',
    prompt:
      'Design a 4-layer ESP32-S3-WROOM-1 controller with USB-C ESD protection (USBLC6), AP2112K 3.3V LDO, BME280 I2C sensor, W25Q128 SPI flash, and Qwiic expansion connector.',
  },
];
