import crypto from 'node:crypto';
import fs from 'node:fs';
import JSZip from 'jszip';
import yauzl from 'yauzl';
import type {
  KiCadFootprintItem,
  KiCadPad,
  KiCadPin,
  KiCadSymbolItem,
  PcbProject,
} from '../types/pcb.ts';

type SExprNode = string | SExprNode[];

function tokenizeSExpr(input: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push(ch);
      i++;
      continue;
    }
    if (ch === '"') {
      let str = '';
      i++;
      while (i < len && input[i] !== '"') {
        if (input[i] === '\\' && i + 1 < len) {
          str += input[i + 1];
          i += 2;
        } else {
          str += input[i];
          i++;
        }
      }
      i++; // closing quote
      tokens.push(str);
      continue;
    }
    let atom = '';
    while (i < len && !/\s|\(|\)/.test(input[i])) {
      atom += input[i];
      i++;
    }
    tokens.push(atom);
  }
  return tokens;
}

function parseSExpr(input: string): SExprNode[] {
  const tokens = tokenizeSExpr(input);
  const stack: SExprNode[][] = [[]];

  for (const tok of tokens) {
    if (tok === '(') {
      const node: SExprNode[] = [];
      stack[stack.length - 1].push(node);
      stack.push(node);
    } else if (tok === ')') {
      if (stack.length > 1) {
        stack.pop();
      }
    } else {
      stack[stack.length - 1].push(tok);
    }
  }
  return stack[0];
}

function findSublists(list: SExprNode[], head: string): SExprNode[][] {
  return list.filter(
    (node): node is SExprNode[] => Array.isArray(node) && node[0] === head
  );
}

function findFirstSublist(list: SExprNode[], head: string): SExprNode[] | undefined {
  return list.find(
    (node): node is SExprNode[] => Array.isArray(node) && node[0] === head
  );
}

function extractProperty(list: SExprNode[], propName: string): string {
  for (const prop of findSublists(list, 'property')) {
    if (prop[1] === propName && typeof prop[2] === 'string') {
      return prop[2];
    }
  }
  return '';
}

function mapPinType(raw: string | undefined): KiCadPin['type'] {
  switch (raw) {
    case 'input':
    case 'output':
    case 'bidirectional':
    case 'power_in':
    case 'power_out':
    case 'passive':
      return raw;
    default:
      return 'unspecified';
  }
}

function toFinite(val: SExprNode | undefined, fallback = 0): number {
  if (typeof val !== 'string') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function parseKiCadSymFile(content: string, libraryName: string): KiCadSymbolItem[] {
  const parsed = parseSExpr(content);
  const root = findFirstSublist(parsed, 'kicad_symbol_lib') || parsed;
  const symbolNodes = findSublists(root, 'symbol');
  const results: KiCadSymbolItem[] = [];
  const extendsMap = new Map<string, string>();
  const byName = new Map<string, KiCadSymbolItem>();

  for (const sym of symbolNodes) {
    const name = typeof sym[1] === 'string' ? sym[1] : 'UnnamedSymbol';
    const ref = extractProperty(sym, 'Reference') || 'U';
    const value = extractProperty(sym, 'Value') || name;
    const footprint = extractProperty(sym, 'Footprint') || '';
    const description = extractProperty(sym, 'Description') || extractProperty(sym, 'ki_description') || '';
    const extendsNode = findFirstSublist(sym, 'extends');
    if (extendsNode && typeof extendsNode[1] === 'string') {
      extendsMap.set(name, extendsNode[1]);
    }

    const pins: KiCadPin[] = [];
    const collectPins = (nodeList: SExprNode[]) => {
      for (const p of findSublists(nodeList, 'pin')) {
        const typeStr = typeof p[1] === 'string' ? p[1] : 'unspecified';
        const atNode = findFirstSublist(p, 'at');
        const nameNode = findFirstSublist(p, 'name');
        const numNode = findFirstSublist(p, 'number');
        const x = atNode ? toFinite(atNode[1], 0) : 0;
        const y = atNode ? toFinite(atNode[2], 0) : 0;
        const angle = atNode ? toFinite(atNode[3], 0) : 0;
        const pinName = nameNode && typeof nameNode[1] === 'string' ? nameNode[1] : 'PIN';
        const pinNum = numNode && typeof numNode[1] === 'string' ? numNode[1] : String(pins.length + 1);
        pins.push({
          number: pinNum,
          name: pinName,
          type: mapPinType(typeStr),
          x,
          y,
          angle,
        });
      }
      for (const subSym of findSublists(nodeList, 'symbol')) {
        collectPins(subSym);
      }
    };

    collectPins(sym);

    const item: KiCadSymbolItem = {
      id: crypto.randomUUID(),
      libraryName,
      name,
      referencePrefix: ref,
      value,
      footprint,
      description,
      pins,
    };
    results.push(item);
    byName.set(name, item);
  }

  // Inherit pins and missing metadata from parent symbols declared via (extends "...")
  for (const item of results) {
    let parentName = extendsMap.get(item.name);
    const visited = new Set<string>([item.name]);
    while (parentName && !visited.has(parentName)) {
      visited.add(parentName);
      const parent = byName.get(parentName);
      if (!parent) break;
      if (item.pins.length === 0 && parent.pins.length > 0) {
        item.pins = parent.pins.map((p) => ({ ...p }));
      }
      if (!item.footprint && parent.footprint) {
        item.footprint = parent.footprint;
      }
      if (!item.description && parent.description) {
        item.description = parent.description;
      }
      parentName = extendsMap.get(parentName);
    }
  }

  return results;
}

export function parseKiCadModFile(content: string, libraryName: string, fileName: string): KiCadFootprintItem {
  const parsed = parseSExpr(content);
  const fpNode =
    findFirstSublist(parsed, 'footprint') ||
    findFirstSublist(parsed, 'module') ||
    parsed;

  const rawName = typeof fpNode[1] === 'string' ? fpNode[1] : fileName.replace(/\.kicad_mod$/i, '');
  const layerNode = findFirstSublist(fpNode, 'layer');
  const descrNode = findFirstSublist(fpNode, 'descr');
  const modelNode = findFirstSublist(fpNode, 'model');

  const pads: KiCadPad[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const p of findSublists(fpNode, 'pad')) {
    const number = typeof p[1] === 'string' ? p[1] : String(pads.length + 1);
    const typeRaw = typeof p[2] === 'string' ? p[2] : 'smd';
    const shapeRaw = typeof p[3] === 'string' ? p[3] : 'rect';
    const atNode = findFirstSublist(p, 'at');
    const sizeNode = findFirstSublist(p, 'size');
    const drillNode = findFirstSublist(p, 'drill');
    const layersNode = findFirstSublist(p, 'layers');

    const x = atNode ? toFinite(atNode[1], 0) : 0;
    const y = atNode ? toFinite(atNode[2], 0) : 0;
    const w = Math.max(0.1, sizeNode ? toFinite(sizeNode[1], 1) : 1);
    const h = Math.max(0.1, sizeNode ? toFinite(sizeNode[2], w) : w);
    const drillVal = drillNode ? toFinite(drillNode[1], 0) : 0;
    const drill = drillVal > 0 ? drillVal : undefined;
    const layers = layersNode
      ? layersNode.slice(1).filter((v): v is string => typeof v === 'string')
      : ['F.Cu', 'F.Paste', 'F.Mask'];

    minX = Math.min(minX, x - w / 2);
    maxX = Math.max(maxX, x + w / 2);
    minY = Math.min(minY, y - h / 2);
    maxY = Math.max(maxY, y + h / 2);

    const padType: KiCadPad['type'] =
      typeRaw === 'thru_hole' || typeRaw === 'np_thru_hole' ? typeRaw : 'smd';
    const padShape: KiCadPad['shape'] =
      shapeRaw === 'circle' || shapeRaw === 'oval' || shapeRaw === 'roundrect'
        ? shapeRaw
        : 'rect';

    pads.push({
      number,
      type: padType,
      shape: padShape,
      x,
      y,
      width: w,
      height: h,
      drill,
      layers,
    });
  }

  const widthMm = Number.isFinite(maxX - minX) ? Math.max(1.2, Number((maxX - minX + 0.8).toFixed(2))) : 4;
  const heightMm = Number.isFinite(maxY - minY) ? Math.max(1.2, Number((maxY - minY + 0.8).toFixed(2))) : 4;

  const lower = rawName.toLowerCase();
  let packageType: KiCadFootprintItem['packageType'] = 'ic';
  let bodyHeightMm = 1.2;
  if (/^r_|^c_|^l_|0402|0603|0805|1206/.test(lower)) {
    packageType = 'passive';
    bodyHeightMm = 0.6;
  } else if (/usb|rj45|sma|pinheader|conn|j\d|jst|sdcard/.test(lower)) {
    packageType = 'connector';
    bodyHeightMm = 6.4;
  } else if (/xtal|osc|crystal/.test(lower)) {
    packageType = 'crystal';
    bodyHeightMm = 1.1;
  } else if (/som|module|esp32|zynq|rp2040/.test(lower)) {
    packageType = 'module';
    bodyHeightMm = 2.8;
  } else if (/diode|led|sod|sot/.test(lower)) {
    packageType = 'diode';
    bodyHeightMm = 0.9;
  }

  return {
    id: crypto.randomUUID(),
    libraryName,
    name: rawName,
    layer: layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : 'F.Cu',
    description: descrNode && typeof descrNode[1] === 'string' ? descrNode[1] : '',
    widthMm,
    heightMm,
    packageType,
    bodyHeightMm,
    pads,
    model3dPath: modelNode && typeof modelNode[1] === 'string' ? modelNode[1] : undefined,
  };
}

export async function parseUploadedArchiveOrFile(
  fileName: string,
  buffer: Buffer
): Promise<{
  libraryName: string;
  symbols: KiCadSymbolItem[];
  footprints: KiCadFootprintItem[];
  modelCount: number;
}> {
  const lowerName = fileName.toLowerCase();
  const baseLibName = fileName.replace(/\.(zip|kicad_sym|kicad_mod)$/i, '');
  const symbols: KiCadSymbolItem[] = [];
  const footprints: KiCadFootprintItem[] = [];
  let modelCount = 0;

  if (lowerName.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.values(zip.files);

    for (const entry of entries) {
      if (entry.dir) continue;
      const entryLower = entry.name.toLowerCase();
      if (entryLower.startsWith('__macosx/')) continue;

      if (entryLower.endsWith('.kicad_sym')) {
        const text = await entry.async('string');
        const libSubName = pathBaseName(entry.name).replace(/\.kicad_sym$/i, '');
        symbols.push(...parseKiCadSymFile(text, libSubName));
      } else if (entryLower.endsWith('.kicad_mod')) {
        const text = await entry.async('string');
        const folderParts = entry.name.split('/').filter(Boolean);
        const prettyParent = folderParts.find((p) => p.endsWith('.pretty'));
        const libSubName = prettyParent
          ? prettyParent.replace(/\.pretty$/i, '')
          : baseLibName;
        footprints.push(parseKiCadModFile(text, libSubName, pathBaseName(entry.name)));
      } else if (entryLower.endsWith('.step') || entryLower.endsWith('.stp') || entryLower.endsWith('.wrl')) {
        modelCount++;
      }
    }
  } else if (lowerName.endsWith('.kicad_sym')) {
    symbols.push(...parseKiCadSymFile(buffer.toString('utf-8'), baseLibName));
  } else if (lowerName.endsWith('.kicad_mod')) {
    footprints.push(parseKiCadModFile(buffer.toString('utf-8'), baseLibName, fileName));
  } else {
    throw new Error('Unsupported file format. Upload .zip, .kicad_sym, or .kicad_mod');
  }

  return {
    libraryName: baseLibName,
    symbols,
    footprints,
    modelCount,
  };
}

export interface ParseProgress {
  scannedEntries: number;
  totalEntries: number;
  symbolCount: number;
  footprintCount: number;
  modelCount: number;
}

export async function parseUploadedFileFromDisk(
  filePath: string,
  originalFileName: string,
  onProgress?: (progress: ParseProgress) => void
): Promise<{
  libraryName: string;
  symbols: KiCadSymbolItem[];
  footprints: KiCadFootprintItem[];
  modelCount: number;
}> {
  const lowerName = originalFileName.toLowerCase();
  const baseLibName = originalFileName.replace(/\.(zip|kicad_sym|kicad_mod)$/i, '');

  if (lowerName.endsWith('.kicad_sym')) {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    const symbols = parseKiCadSymFile(content, baseLibName);
    onProgress?.({
      scannedEntries: 1,
      totalEntries: 1,
      symbolCount: symbols.length,
      footprintCount: 0,
      modelCount: 0,
    });
    return { libraryName: baseLibName, symbols, footprints: [], modelCount: 0 };
  }

  if (lowerName.endsWith('.kicad_mod')) {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    const footprints = [parseKiCadModFile(content, baseLibName, originalFileName)];
    onProgress?.({
      scannedEntries: 1,
      totalEntries: 1,
      symbolCount: 0,
      footprintCount: footprints.length,
      modelCount: 0,
    });
    return { libraryName: baseLibName, symbols: [], footprints, modelCount: 0 };
  }

  if (!lowerName.endsWith('.zip')) {
    throw new Error('Unsupported file format. Upload .zip, .kicad_sym, or .kicad_mod');
  }

  return new Promise((resolve, reject) => {
    const symbols: KiCadSymbolItem[] = [];
    const footprints: KiCadFootprintItem[] = [];
    let modelCount = 0;
    let scannedEntries = 0;

    yauzl.open(filePath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        reject(openErr || new Error('Unable to open ZIP archive'));
        return;
      }

      const totalEntries = zipfile.entryCount || 1;
      let finished = false;

      const emitProgress = (force = false) => {
        if (!onProgress) return;
        if (force || scannedEntries % 25 === 0 || scannedEntries === totalEntries) {
          onProgress({
            scannedEntries,
            totalEntries,
            symbolCount: symbols.length,
            footprintCount: footprints.length,
            modelCount,
          });
        }
      };

      zipfile.on('error', (err) => {
        if (!finished) {
          finished = true;
          reject(err);
        }
      });

      zipfile.on('end', () => {
        if (!finished) {
          finished = true;
          emitProgress(true);
          resolve({
            libraryName: baseLibName,
            symbols,
            footprints,
            modelCount,
          });
        }
      });

      zipfile.on('entry', (entry) => {
        scannedEntries++;
        const entryName = String(entry.fileName || '');
        const entryLower = entryName.toLowerCase();

        if (entryName.endsWith('/') || entryLower.startsWith('__macosx/')) {
          emitProgress();
          zipfile.readEntry();
          return;
        }

        const isSym = entryLower.endsWith('.kicad_sym');
        const isMod = entryLower.endsWith('.kicad_mod');
        const is3d =
          entryLower.endsWith('.step') ||
          entryLower.endsWith('.stp') ||
          entryLower.endsWith('.wrl');

        if (is3d) {
          modelCount++;
          emitProgress();
          zipfile.readEntry();
          return;
        }

        if (!isSym && !isMod) {
          emitProgress();
          zipfile.readEntry();
          return;
        }

        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            emitProgress();
            zipfile.readEntry();
            return;
          }

          const chunks: Buffer[] = [];
          let byteCount = 0;
          const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
          let aborted = false;

          readStream.on('data', (chunk: Buffer) => {
            byteCount += chunk.length;
            if (byteCount > MAX_ENTRY_BYTES) {
              aborted = true;
              readStream.destroy();
              return;
            }
            chunks.push(chunk);
          });

          readStream.on('error', () => {
            emitProgress();
            zipfile.readEntry();
          });

          readStream.on('end', () => {
            if (!aborted) {
              try {
                const text = Buffer.concat(chunks).toString('utf-8');
                if (isSym) {
                  const libSubName = pathBaseName(entryName).replace(/\.kicad_sym$/i, '');
                  symbols.push(...parseKiCadSymFile(text, libSubName));
                } else if (isMod) {
                  const folderParts: string[] = entryName.split('/').filter(Boolean);
                  const prettyParent = folderParts.find((p: string) => p.endsWith('.pretty'));
                  const libSubName = prettyParent
                    ? prettyParent.replace(/\.pretty$/i, '')
                    : baseLibName;
                  footprints.push(parseKiCadModFile(text, libSubName, pathBaseName(entryName)));
                }
              } catch (parseErr) {
                console.warn(`Skipped malformed KiCad entry ${entryName}:`, parseErr);
              }
            }
            emitProgress();
            zipfile.readEntry();
          });
        });
      });

      zipfile.readEntry();
    });
  });
}

function pathBaseName(p: string): string {
  const parts = p.split('/');
  return parts[parts.length - 1] || p;
}

export function generateKiCadSchematicSexpr(project: PcbProject): string {
  const lines: string[] = [
    `(kicad_sch (version 20231120) (generator "circuitagent_ai_agent")`,
    `  (uuid "${project.id}")`,
    `  (paper "A3")`,
    `  (title_block`,
    `    (title "${escapeSexpr(project.name)}")`,
    `    (comment 1 "${escapeSexpr(project.description)}")`,
    `  )`,
  ];

  for (const comp of project.schematicComponents) {
    lines.push(
      `  (symbol (lib_id "${escapeSexpr(comp.symbolName)}") (at ${comp.x.toFixed(2)} ${comp.y.toFixed(2)} ${comp.rotation}) (unit 1)`,
      `    (uuid "${comp.id}")`,
      `    (property "Reference" "${escapeSexpr(comp.ref)}" (at ${comp.x.toFixed(2)} ${(comp.y - 4).toFixed(2)} 0))`,
      `    (property "Value" "${escapeSexpr(comp.value)}" (at ${comp.x.toFixed(2)} ${(comp.y + 4).toFixed(2)} 0))`,
      `    (property "Footprint" "${escapeSexpr(comp.footprint)}" (at ${comp.x.toFixed(2)} ${(comp.y + 8).toFixed(2)} 0))`,
      `  )`
    );
  }

  for (const wire of project.schematicWires) {
    for (let i = 0; i < wire.points.length - 1; i++) {
      const a = wire.points[i];
      const b = wire.points[i + 1];
      lines.push(
        `  (wire (pts (xy ${a.x.toFixed(2)} ${a.y.toFixed(2)}) (xy ${b.x.toFixed(2)} ${b.y.toFixed(2)})) (stroke (width 0) (type default)) (uuid "${wire.id}-${i}"))`
      );
    }
  }

  for (const lbl of project.schematicLabels) {
    lines.push(
      `  (label "${escapeSexpr(lbl.name)}" (at ${lbl.x.toFixed(2)} ${lbl.y.toFixed(2)} 0) (effects (font (size 1.27 1.27))) (uuid "${lbl.id}"))`
    );
  }

  lines.push(`)`);
  return lines.join('\n');
}

export function generateKiCadPcbSexpr(project: PcbProject): string {
  const { widthMm, heightMm, layers, thicknessMm, mountingHoles } = project.edgeCuts;
  const netMap = new Map<string, number>();
  netMap.set('', 0);
  let netCounter = 1;

  for (const trace of project.traces) {
    if (!netMap.has(trace.netName)) {
      netMap.set(trace.netName, netCounter++);
    }
  }
  for (const fp of project.footprints) {
    for (const pad of fp.pads) {
      if (pad.netName && !netMap.has(pad.netName)) {
        netMap.set(pad.netName, netCounter++);
      }
    }
  }

  const lines: string[] = [
    `(kicad_pcb (version 20240108) (generator "circuitagent_kicad_backend")`,
    `  (general (thickness ${thicknessMm.toFixed(2)}))`,
    `  (paper "A4")`,
    `  (layers`,
    `    (0 "F.Cu" signal)`,
  ];

  if (layers >= 4) {
    lines.push(`    (1 "In1.Cu" power)`);
    lines.push(`    (2 "In2.Cu" signal)`);
  }
  if (layers >= 6) {
    lines.push(`    (3 "In3.Cu" signal)`);
    lines.push(`    (4 "In4.Cu" power)`);
  }
  lines.push(
    `    (31 "B.Cu" signal)`,
    `    (36 "B.SilkS" user)`,
    `    (37 "F.SilkS" user)`,
    `    (38 "B.Mask" user)`,
    `    (39 "F.Mask" user)`,
    `    (44 "Edge.Cuts" user)`,
    `  )`
  );

  for (const [name, idx] of netMap.entries()) {
    lines.push(`  (net ${idx} "${escapeSexpr(name)}")`);
  }

  // Board Edge.Cuts outline
  lines.push(
    `  (gr_rect (start 0 0) (end ${widthMm.toFixed(2)} ${heightMm.toFixed(2)}) (stroke (width 0.15) (type solid)) (fill none) (layer "Edge.Cuts"))`
  );

  // Mounting holes
  for (const hole of mountingHoles) {
    lines.push(
      `  (footprint "MountingHole:MountingHole_${hole.drillMm.toFixed(1)}mm_Pad" (layer "F.Cu") (at ${hole.x.toFixed(2)} ${hole.y.toFixed(2)})`,
      `    (pad "1" thru_hole circle (at 0 0) (size ${hole.padMm.toFixed(2)} ${hole.padMm.toFixed(2)}) (drill ${hole.drillMm.toFixed(2)}) (layers "*.Cu" "*.Mask"))`,
      `  )`
    );
  }

  // Footprints
  for (const fp of project.footprints) {
    lines.push(
      `  (footprint "${escapeSexpr(fp.footprintName)}" (layer "${fp.layer}") (at ${fp.x.toFixed(2)} ${fp.y.toFixed(2)} ${fp.rotation})`,
      `    (property "Reference" "${escapeSexpr(fp.ref)}")`,
      `    (property "Value" "${escapeSexpr(fp.value)}")`
    );
    for (const pad of fp.pads) {
      const netIdx = pad.netName ? netMap.get(pad.netName) || 0 : 0;
      const drillPart = pad.drill ? ` (drill ${pad.drill.toFixed(2)})` : '';
      lines.push(
        `    (pad "${escapeSexpr(pad.number)}" ${pad.type} ${pad.shape} (at ${pad.x.toFixed(2)} ${pad.y.toFixed(2)}) (size ${pad.width.toFixed(2)} ${pad.height.toFixed(2)})${drillPart} (layers ${pad.layers.map((l) => `"${l}"`).join(' ')}) (net ${netIdx} "${escapeSexpr(pad.netName || '')}"))`
      );
    }
    lines.push(`  )`);
  }

  // Routed traces
  for (const trace of project.traces) {
    const netIdx = netMap.get(trace.netName) || 0;
    for (let i = 0; i < trace.points.length - 1; i++) {
      const a = trace.points[i];
      const b = trace.points[i + 1];
      lines.push(
        `  (segment (start ${a.x.toFixed(3)} ${a.y.toFixed(3)}) (end ${b.x.toFixed(3)} ${b.y.toFixed(3)}) (width ${trace.widthMm.toFixed(3)}) (layer "${trace.layer}") (net ${netIdx}))`
      );
    }
  }

  // Vias
  for (const via of project.vias) {
    const netIdx = netMap.get(via.netName) || 0;
    lines.push(
      `  (via (at ${via.x.toFixed(3)} ${via.y.toFixed(3)}) (size ${via.diameterMm.toFixed(2)}) (drill ${via.drillMm.toFixed(2)}) (layers "${via.fromLayer}" "${via.toLayer}") (net ${netIdx}))`
    );
  }

  lines.push(`)`);
  return lines.join('\n');
}

export function generateSpecctraDsn(project: PcbProject): string {
  const { widthMm, heightMm } = project.edgeCuts;
  return [
    `(pcb "${escapeSexpr(project.name)}.dsn"`,
    `  (parser (string_quote ") (space_in_quoted_tokens on) (host_cad "KiCad") (host_version "8.0"))`,
    `  (resolution um 10)`,
    `  (unit um)`,
    `  (structure`,
    `    (boundary (rect pcb 0 0 ${(widthMm * 1000).toFixed(0)} ${(heightMm * 1000).toFixed(0)}))`,
    `    (rule (width ${(project.autorouteConfig.trackWidthMm * 1000).toFixed(0)}) (clearance ${(project.autorouteConfig.clearanceMm * 1000).toFixed(0)}))`,
    `  )`,
    `  (placement`,
    ...project.footprints.map(
      (fp) =>
        `    (component "${escapeSexpr(fp.footprintName)}" (place ${escapeSexpr(fp.ref)} ${(fp.x * 1000).toFixed(0)} ${(fp.y * 1000).toFixed(0)} front ${fp.rotation}))`
    ),
    `  )`,
    `)`,
  ].join('\n');
}

function escapeSexpr(str: string): string {
  return String(str).replace(/"/g, '\\"');
}
