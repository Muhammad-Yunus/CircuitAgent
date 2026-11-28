export type SolderMaskColor = 'midnight' | 'sage' | 'lavender' | 'obsidian' | 'ivory';

export type AutorouteEngineId = 'astar-lee' | 'push-shove' | 'fanout-diff';

export interface MountingHole {
  id: string;
  x: number;
  y: number;
  drillMm: number;
  padMm: number;
}

export interface BoardEdgeCuts {
  presetName: string;
  shape: 'rectangle' | 'rounded_rect';
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  layers: 2 | 4 | 6 | 8;
  thicknessMm: number;
  copperWeightOz: number;
  solderMask: SolderMaskColor;
  mountingHoles: MountingHole[];
}

export interface AutorouteConfig {
  engine: AutorouteEngineId;
  trackWidthMm: number;
  clearanceMm: number;
  viaDrillMm: number;
  viaDiameterMm: number;
  diffPairGapMm: number;
  prefer45Deg: boolean;
  ripUpIterations: number;
}

export interface KiCadPin {
  number: string;
  name: string;
  type: 'input' | 'output' | 'bidirectional' | 'power_in' | 'power_out' | 'passive' | 'unspecified';
  x: number;
  y: number;
  angle: number;
}

export interface KiCadSymbolItem {
  id: string;
  libraryName: string;
  name: string;
  referencePrefix: string;
  value: string;
  footprint: string;
  description: string;
  pins: KiCadPin[];
  rawSexpr?: string;
}

export interface KiCadPad {
  number: string;
  type: 'smd' | 'thru_hole' | 'np_thru_hole';
  shape: 'rect' | 'roundrect' | 'circle' | 'oval';
  x: number;
  y: number;
  width: number;
  height: number;
  drill?: number;
  layers: string[];
  netName?: string;
}

export interface KiCadFootprintItem {
  id: string;
  libraryName: string;
  name: string;
  layer: string;
  description: string;
  widthMm: number;
  heightMm: number;
  packageType: 'ic' | 'passive' | 'connector' | 'module' | 'crystal' | 'diode';
  bodyHeightMm: number;
  pads: KiCadPad[];
  model3dPath?: string;
  rawSexpr?: string;
}

export interface KiCadLibraryRecord {
  id: string;
  userId: string;
  name: string;
  sourceFileName: string;
  storageKey: string;
  symbolCount: number;
  footprintCount: number;
  modelCount: number;
  symbols: KiCadSymbolItem[];
  footprints: KiCadFootprintItem[];
  createdAt: string;
}

export interface SchematicPinInstance {
  number: string;
  name: string;
  type: KiCadPin['type'];
  x: number;
  y: number;
  netName: string;
}

export interface SchematicComponent {
  id: string;
  ref: string;
  value: string;
  symbolName: string;
  footprint: string;
  sheetId: string;
  x: number;
  y: number;
  rotation: number;
  pins: SchematicPinInstance[];
}

export interface SchematicWire {
  id: string;
  sheetId: string;
  points: { x: number; y: number }[];
  netName: string;
}

export interface SchematicNetLabel {
  id: string;
  sheetId: string;
  name: string;
  x: number;
  y: number;
  kind: 'net' | 'power' | 'gnd';
}

export interface SchematicSheet {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  status: 'pending' | 'review' | 'complete';
  partCount: number;
  netCount: number;
}

export interface PcbFootprintInstance {
  id: string;
  ref: string;
  value: string;
  footprintName: string;
  packageType: KiCadFootprintItem['packageType'];
  x: number;
  y: number;
  rotation: number;
  layer: 'F.Cu' | 'B.Cu';
  widthMm: number;
  heightMm: number;
  bodyHeightMm: number;
  pads: KiCadPad[];
  placed: boolean;
}

export interface PcbTrace {
  id: string;
  netName: string;
  layer: 'F.Cu' | 'In1.Cu' | 'In2.Cu' | 'In3.Cu' | 'In4.Cu' | 'B.Cu';
  widthMm: number;
  points: { x: number; y: number }[];
  isDiffPair?: boolean;
}

export interface PcbVia {
  id: string;
  netName: string;
  x: number;
  y: number;
  drillMm: number;
  diameterMm: number;
  fromLayer: string;
  toLayer: string;
}

export interface PcbZone {
  id: string;
  netName: string;
  layer: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrcViolation {
  id: string;
  severity: 'error' | 'warning';
  rule: string;
  message: string;
  x: number;
  y: number;
}

export interface SpiceCurve {
  label: string;
  color: string;
  points: { x: number; y: number }[];
}

export interface SpiceAnalysis {
  title: string;
  subtitle: string;
  xLabel: string;
  yLabel: string;
  chosenValue: string;
  summaryValue: string;
  summaryText: string;
  curves: SpiceCurve[];
}

export interface IbisAnalysis {
  seriesResistorOhm: number;
  overshootBeforeV: number;
  overshootAfterV: number;
  summaryText: string;
}

export interface StaLane {
  lane: number;
  setupNs: number;
  holdNs: number;
}

export interface StaAnalysis {
  title: string;
  subtitle: string;
  minSlackNs: number;
  totalNetsChecked: number;
  lanes: StaLane[];
}

export interface DesignMetrics {
  sheetCount: number;
  partCount: number;
  netCount: number;
  footprintCount: number;
  viaCount: number;
  trackLengthMeters: number;
  completionPercent: number;
  drcErrors: number;
  drcWarnings: number;
}

export interface CommitLogEntry {
  hash: string;
  stage: 'schematic' | 'placement' | 'planes' | 'routing' | 'analyses' | 'export';
  message: string;
  timestamp: string;
}

export interface PcbProject {
  id: string;
  userId: string;
  name: string;
  description: string;
  prompt: string;
  stage: 'schematic' | 'placement' | 'routing' | 'stackup3d' | 'analyses';
  edgeCuts: BoardEdgeCuts;
  autorouteConfig: AutorouteConfig;
  sheets: SchematicSheet[];
  schematicComponents: SchematicComponent[];
  schematicWires: SchematicWire[];
  schematicLabels: SchematicNetLabel[];
  footprints: PcbFootprintInstance[];
  traces: PcbTrace[];
  vias: PcbVia[];
  zones: PcbZone[];
  drcViolations: DrcViolation[];
  metrics: DesignMetrics;
  spice: SpiceAnalysis;
  ibis: IbisAnalysis;
  sta: StaAnalysis;
  commits: CommitLogEntry[];
  storageKeys?: {
    kicadSch?: string;
    kicadPcb?: string;
    specctraDsn?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}
