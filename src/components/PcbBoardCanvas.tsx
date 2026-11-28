import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Layers, Play, RefreshCw } from 'lucide-react';
import type { PcbFootprintInstance, PcbProject } from '../types/pcb.ts';

interface PcbBoardCanvasProps {
  project: PcbProject;
  mode: 'placement' | 'routing';
  onUpdateFootprints: (next: PcbFootprintInstance[]) => void;
  onReroute: () => void;
  isRouting?: boolean;
}

const LAYER_COLORS: Record<string, string> = {
  'F.Cu': '#f4a48e',
  'In1.Cu': '#f0c975',
  'In2.Cu': '#74d9b8',
  'In3.Cu': '#bfa8ff',
  'In4.Cu': '#e8a2c8',
  'B.Cu': '#8ea5ff',
};

export function PcbBoardCanvas({
  project,
  mode,
  onUpdateFootprints,
  onReroute,
  isRouting,
}: PcbBoardCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [selectedFpId, setSelectedFpId] = useState<string | null>(null);
  const [showRatsnest, setShowRatsnest] = useState(mode === 'placement');
  const [visibleLayers, setVisibleLayers] = useState<Record<string, boolean>>({
    'F.Cu': true,
    'In1.Cu': true,
    'In2.Cu': true,
    'In3.Cu': true,
    'B.Cu': true,
  });
  const [traceProgress, setTraceProgress] = useState<number>(100);
  const [animating, setAnimating] = useState(false);

  const { widthMm, heightMm, cornerRadiusMm, mountingHoles, solderMask } = project.edgeCuts;

  const maskFill = useMemo(() => {
    switch (solderMask) {
      case 'sage':
        return '#1e3a33';
      case 'lavender':
        return '#26233d';
      case 'obsidian':
        return '#161920';
      case 'ivory':
        return '#d9d5cb';
      default:
        return '#0f1b33';
    }
  }, [solderMask]);

  const visibleTraces = useMemo(() => {
    const filtered = project.traces.filter((t) => visibleLayers[t.layer] !== false);
    const limit = Math.ceil((filtered.length * traceProgress) / 100);
    return filtered.slice(0, limit);
  }, [project.traces, visibleLayers, traceProgress]);

  const ratsnestLines = useMemo(() => {
    if (!showRatsnest) return [];
    const nets = new Map<string, { x: number; y: number }[]>();
    for (const fp of project.footprints) {
      for (const pad of fp.pads) {
        if (!pad.netName || pad.netName === 'NC') continue;
        const arr = nets.get(pad.netName) || [];
        arr.push({ x: fp.x + pad.x, y: fp.y + pad.y });
        nets.set(pad.netName, arr);
      }
    }
    const lines: { x1: number; y1: number; x2: number; y2: number; net: string }[] = [];
    for (const [net, pts] of nets.entries()) {
      for (let i = 0; i < pts.length - 1; i++) {
        lines.push({
          x1: pts[i].x,
          y1: pts[i].y,
          x2: pts[i + 1].x,
          y2: pts[i + 1].y,
          net,
        });
      }
    }
    return lines;
  }, [project.footprints, showRatsnest]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const viewW = widthMm + 24;
    const viewH = heightMm + 24;
    const svgX = ((e.clientX - rect.left) / rect.width) * viewW - 12;
    const svgY = ((e.clientY - rect.top) / rect.height) * viewH - 12;

    const clampedX = Number(Math.max(4, Math.min(widthMm - 4, svgX)).toFixed(2));
    const clampedY = Number(Math.max(4, Math.min(heightMm - 4, svgY)).toFixed(2));

    onUpdateFootprints(
      project.footprints.map((fp) =>
        fp.id === draggingId ? { ...fp, x: clampedX, y: clampedY, placed: true } : fp
      )
    );
  };

  const playAutorouteAnimation = () => {
    if (animating) return;
    setAnimating(true);
    setTraceProgress(0);
    let pct = 0;
    const timer = window.setInterval(() => {
      pct += 6;
      if (pct >= 100) {
        setTraceProgress(100);
        setAnimating(false);
        window.clearInterval(timer);
      } else {
        setTraceProgress(pct);
      }
    }, 45);
  };

  const selectedFp = project.footprints.find((f) => f.id === selectedFpId) || null;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a]">
        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <span className="font-display font-semibold text-sm">
            {mode === 'placement' ? 'Placement & Rat’s Nest' : `Autorouted Board (${project.autorouteConfig.engine})`}
          </span>
          <span className="font-mono text-[#535c75] dark:text-[#a7b3cf]">
            {widthMm} × {heightMm} mm · {project.edgeCuts.layers}L · {project.metrics.footprintCount} footprints ·{' '}
            {project.metrics.viaCount} vias · {project.metrics.trackLengthMeters} m track
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRatsnest((s) => !s)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showRatsnest
                ? 'border-[#5c76e0] dark:border-[#8ea5ff] bg-[#f1f4fd] dark:bg-[#182238]'
                : 'border-[#e2e6f2] dark:border-[#232e46]'
            }`}
          >
            Airwires
          </button>

          <button
            type="button"
            onClick={playAutorouteAnimation}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Replay Route</span>
          </button>

          <button
            type="button"
            disabled={isRouting}
            onClick={onReroute}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#379c7d] hover:bg-[#2d856a] dark:bg-[#74d9b8] dark:hover:bg-[#5ec6a4] text-white dark:text-[#0b101b] text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRouting ? 'animate-spin' : ''}`} />
            <span>{isRouting ? 'Routing...' : 'Re-Run Autorouter'}</span>
          </button>
        </div>
      </div>

      {/* Main Canvas + Layer / DRC Inspector */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-9 relative bg-[#f3f5fb] dark:bg-[#090e18] flex items-center justify-center p-5 overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`-12 -12 ${widthMm + 24} ${heightMm + 24}`}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
            className="w-full h-full max-h-[70vh] select-none"
          >
            {/* Copper Planes / Zones */}
            {project.zones.map((z) =>
              visibleLayers[z.layer] !== false ? (
                <rect
                  key={z.id}
                  x={z.x}
                  y={z.y}
                  width={z.width}
                  height={z.height}
                  rx={1.5}
                  fill={LAYER_COLORS[z.layer] || '#74d9b8'}
                  fillOpacity={0.07}
                />
              ) : null
            )}

            {/* Board Substrate & Edge.Cuts Outline */}
            <rect
              x={0}
              y={0}
              width={widthMm}
              height={heightMm}
              rx={cornerRadiusMm}
              ry={cornerRadiusMm}
              fill={maskFill}
              stroke="#e8c170"
              strokeWidth={0.55}
            />

            {/* Mounting Holes */}
            {mountingHoles.map((hole) => (
              <g key={hole.id}>
                <circle cx={hole.x} cy={hole.y} r={hole.padMm / 2} fill="#d8b96b" />
                <circle cx={hole.x} cy={hole.y} r={hole.drillMm / 2} fill="#090e18" />
              </g>
            ))}

            {/* Rat's Nest Airwires */}
            {showRatsnest &&
              ratsnestLines.map((line, idx) => (
                <line
                  key={idx}
                  x1={line.x1}
                  y1={line.y1}
                  x2={line.x2}
                  y2={line.y2}
                  stroke="#8ea5ff"
                  strokeOpacity={0.35}
                  strokeWidth={0.22}
                  strokeDasharray="0.8 0.8"
                />
              ))}

            {/* Routed Traces */}
            {visibleTraces.map((trace) => (
              <polyline
                key={trace.id}
                fill="none"
                stroke={LAYER_COLORS[trace.layer] || '#f4a48e'}
                strokeWidth={Math.max(0.28, trace.widthMm * 1.4)}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.88}
                points={trace.points.map((p) => `${p.x},${p.y}`).join(' ')}
              />
            ))}

            {/* Vias */}
            {traceProgress >= 95 &&
              project.vias.map((via) => (
                <g key={via.id}>
                  <circle cx={via.x} cy={via.y} r={via.diameterMm / 2} fill="#d8b96b" />
                  <circle cx={via.x} cy={via.y} r={via.drillMm / 2} fill="#090e18" />
                </g>
              ))}

            {/* Footprints & Pads */}
            {project.footprints.map((fp) => {
              const isSelected = selectedFpId === fp.id;
              return (
                <g
                  key={fp.id}
                  transform={`translate(${fp.x}, ${fp.y}) rotate(${fp.rotation})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingId(fp.id);
                    setSelectedFpId(fp.id);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {/* Courtyard / Silkscreen */}
                  <rect
                    x={-fp.widthMm / 2}
                    y={-fp.heightMm / 2}
                    width={fp.widthMm}
                    height={fp.heightMm}
                    rx={0.35}
                    fill={isSelected ? 'rgba(142, 165, 255, 0.18)' : 'rgba(255,255,255,0.04)'}
                    stroke={isSelected ? '#8ea5ff' : '#cbd5e1'}
                    strokeOpacity={isSelected ? 1 : 0.45}
                    strokeWidth={isSelected ? 0.45 : 0.22}
                  />

                  {/* Pads */}
                  {fp.pads.map((pad, pIdx) => (
                    <rect
                      key={`${fp.id}-pad-${pIdx}`}
                      x={pad.x - pad.width / 2}
                      y={pad.y - pad.height / 2}
                      width={pad.width}
                      height={pad.height}
                      rx={pad.shape === 'circle' ? pad.width / 2 : 0.12}
                      fill="#e5c16c"
                    />
                  ))}

                  <text
                    x={0}
                    y={0.9}
                    textAnchor="middle"
                    fontSize={Math.min(2.4, Math.max(1.3, fp.widthMm / 4.2))}
                    fill="#edf1fb"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.88}
                  >
                    {fp.ref}
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="absolute bottom-4 left-4 px-3 py-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-white/90 dark:bg-[#131a2a]/90 text-xs text-[#535c75] dark:text-[#a7b3cf]">
            Drag any component inside Edge.Cuts, then click Re-Run Autorouter.
          </div>
        </div>

        {/* Right Layer & DRC Panel */}
        <div className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-4 overflow-y-auto space-y-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-display font-semibold mb-2.5">
              <Layers className="w-3.5 h-3.5 text-[#5c76e0] dark:text-[#8ea5ff]" />
              <span>Copper Layers</span>
            </div>
            <div className="space-y-1.5">
              {Object.entries(LAYER_COLORS).map(([layer, color]) => (
                <label
                  key={layer}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337] cursor-pointer text-xs"
                >
                  <span className="flex items-center gap-2 font-mono">
                    <span
                      className="w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: color }}
                    />
                    <span>{layer}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={visibleLayers[layer] !== false}
                    onChange={(e) =>
                      setVisibleLayers((prev) => ({ ...prev, [layer]: e.target.checked }))
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          {selectedFp && (
            <div className="pt-4 border-t border-[#e2e6f2] dark:border-[#232e46] space-y-2 text-xs">
              <div className="font-display font-semibold">Selected Footprint</div>
              <div className="font-mono text-[#5c76e0] dark:text-[#8ea5ff]">
                {selectedFp.ref} · {selectedFp.value}
              </div>
              <div className="font-mono text-[11px] text-[#7b849e] tabular-nums">
                Position: ({selectedFp.x}mm, {selectedFp.y}mm) · {selectedFp.rotation}°
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateFootprints(
                    project.footprints.map((f) =>
                      f.id === selectedFp.id ? { ...f, rotation: (f.rotation + 90) % 360 } : f
                    )
                  )
                }
                className="px-2.5 py-1 rounded-md border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
              >
                Rotate 90°
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-[#e2e6f2] dark:border-[#232e46] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-display font-semibold">DRC Verification</span>
              <span className="font-mono tabular-nums text-[#535c75] dark:text-[#a7b3cf]">
                {project.metrics.drcErrors} err · {project.metrics.drcWarnings} warn
              </span>
            </div>

            {project.drcViolations.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-[#379c7d] dark:text-[#74d9b8]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>All Edge.Cuts clearances and mounting holes pass DRC.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {project.drcViolations.map((v) => (
                  <div
                    key={v.id}
                    className="p-2.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0e1422] text-xs"
                  >
                    <div className="flex items-center gap-1.5 font-medium text-[#c9912b] dark:text-[#f0c975]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{v.rule}</span>
                    </div>
                    <p className="text-[11px] text-[#535c75] dark:text-[#a7b3cf] mt-1">
                      {v.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
