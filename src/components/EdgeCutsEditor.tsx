import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { AUTOROUTE_ENGINES, EDGE_CUT_PRESETS } from '../lib/presets.ts';
import type { AutorouteConfig, BoardEdgeCuts, SolderMaskColor } from '../types/pcb.ts';

interface EdgeCutsEditorProps {
  edgeCuts: BoardEdgeCuts;
  autorouteConfig: AutorouteConfig;
  onChangeEdgeCuts: (next: BoardEdgeCuts) => void;
  onChangeAutoroute: (next: AutorouteConfig) => void;
  onApplyToProject?: () => void;
  hasActiveProject: boolean;
  isBusy?: boolean;
}

const SOLDER_MASK_OPTIONS: { id: SolderMaskColor; label: string; swatch: string }[] = [
  { id: 'midnight', label: 'Midnight Blueprint', swatch: '#142038' },
  { id: 'sage', label: 'Pastel Sage', swatch: '#3d6b5e' },
  { id: 'lavender', label: 'Soft Lavender', swatch: '#4f4b78' },
  { id: 'obsidian', label: 'Matte Obsidian', swatch: '#20242d' },
  { id: 'ivory', label: 'Porcelain Ivory', swatch: '#d6d2c8' },
];

export function EdgeCutsEditor({
  edgeCuts,
  autorouteConfig,
  onChangeEdgeCuts,
  onChangeAutoroute,
  onApplyToProject,
  hasActiveProject,
  isBusy,
}: EdgeCutsEditorProps) {
  const applyPreset = (presetId: string) => {
    const found = EDGE_CUT_PRESETS.find((p) => p.id === presetId);
    if (found) {
      onChangeEdgeCuts({
        ...found.edgeCuts,
        mountingHoles: found.edgeCuts.mountingHoles.map((h) => ({ ...h })),
      });
    }
  };

  const addMountingHole = () => {
    const idx = edgeCuts.mountingHoles.length + 1;
    onChangeEdgeCuts({
      ...edgeCuts,
      mountingHoles: [
        ...edgeCuts.mountingHoles,
        {
          id: `mh-${Date.now()}`,
          x: Number((edgeCuts.widthMm / 2).toFixed(1)),
          y: Number((edgeCuts.heightMm / 2).toFixed(1)),
          drillMm: 3.2,
          padMm: 6.0,
        },
      ],
    });
    void idx;
  };

  const removeHole = (id: string) => {
    onChangeEdgeCuts({
      ...edgeCuts,
      mountingHoles: edgeCuts.mountingHoles.filter((h) => h.id !== id),
    });
  };

  const updateHole = (id: string, field: 'x' | 'y' | 'drillMm', value: number) => {
    onChangeEdgeCuts({
      ...edgeCuts,
      mountingHoles: edgeCuts.mountingHoles.map((h) =>
        h.id === id ? { ...h, [field]: Number.isFinite(value) ? value : h[field] } : h
      ),
    });
  };

  const selectedMask =
    SOLDER_MASK_OPTIONS.find((m) => m.id === edgeCuts.solderMask) || SOLDER_MASK_OPTIONS[0];

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold">
              Edge.Cuts Geometry &amp; Autorouter Configuration
            </h2>
            <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
              Define board outline dimensions, mounting holes, copper layer stack-up, and the
              autorouting engine before or after AI PCB synthesis.
            </p>
          </div>
          {hasActiveProject && onApplyToProject && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onApplyToProject}
              className="px-4 py-2 rounded-lg bg-[#5c76e0] hover:bg-[#4c65cd] dark:bg-[#7b94f8] dark:hover:bg-[#6b84eb] text-white dark:text-[#0b101b] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {isBusy ? 'Re-routing Board...' : 'Apply Edge.Cuts & Re-Route'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Form Controls */}
          <div className="lg:col-span-7 space-y-6">
            {/* Presets */}
            <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-5 space-y-4">
              <div className="text-sm font-display font-semibold">Board Presets &amp; Outline</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {EDGE_CUT_PRESETS.map((preset) => {
                  const active = edgeCuts.presetName === preset.edgeCuts.presetName;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors ${
                        active
                          ? 'border-[#5c76e0] dark:border-[#8ea5ff] bg-[#f1f4fd] dark:bg-[#182238] text-[#1a2033] dark:text-white'
                          : 'border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337] text-[#535c75] dark:text-[#a7b3cf]'
                      }`}
                    >
                      <div className="font-medium">{preset.edgeCuts.presetName}</div>
                      <div className="font-mono text-[11px] opacity-80 tabular-nums mt-0.5">
                        {preset.edgeCuts.widthMm} × {preset.edgeCuts.heightMm} mm ·{' '}
                        {preset.edgeCuts.layers}L
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Width (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={400}
                    step={1}
                    value={edgeCuts.widthMm}
                    onChange={(e) =>
                      onChangeEdgeCuts({
                        ...edgeCuts,
                        presetName: 'Custom',
                        widthMm: Math.max(20, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Height (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={400}
                    step={1}
                    value={edgeCuts.heightMm}
                    onChange={(e) =>
                      onChangeEdgeCuts({
                        ...edgeCuts,
                        presetName: 'Custom',
                        heightMm: Math.max(20, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Corner R (mm)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={edgeCuts.cornerRadiusMm}
                    onChange={(e) =>
                      onChangeEdgeCuts({
                        ...edgeCuts,
                        cornerRadiusMm: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Copper Layers
                  </label>
                  <select
                    value={edgeCuts.layers}
                    onChange={(e) =>
                      onChangeEdgeCuts({
                        ...edgeCuts,
                        layers: Number(e.target.value) as BoardEdgeCuts['layers'],
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  >
                    <option value={2}>2 Layers</option>
                    <option value={4}>4 Layers</option>
                    <option value={6}>6 Layers</option>
                    <option value={8}>8 Layers</option>
                  </select>
                </div>
              </div>

              {/* Solder Mask Finish */}
              <div className="pt-2">
                <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-2">
                  Solder Mask Finish
                </label>
                <div className="flex flex-wrap gap-2">
                  {SOLDER_MASK_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeEdgeCuts({ ...edgeCuts, solderMask: opt.id })}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        edgeCuts.solderMask === opt.id
                          ? 'border-[#5c76e0] dark:border-[#8ea5ff] bg-[#f1f4fd] dark:bg-[#182238] font-medium'
                          : 'border-[#e2e6f2] dark:border-[#232e46]'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-sm border border-black/15"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Autoroute Engine Selector */}
            <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-5 space-y-4">
              <div className="text-sm font-display font-semibold">Autoroute Engine Selection</div>
              <div className="space-y-2.5">
                {AUTOROUTE_ENGINES.map((engine) => {
                  const active = autorouteConfig.engine === engine.id;
                  return (
                    <button
                      key={engine.id}
                      type="button"
                      onClick={() =>
                        onChangeAutoroute({ ...autorouteConfig, engine: engine.id })
                      }
                      className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
                        active
                          ? 'border-[#379c7d] dark:border-[#74d9b8] bg-[#eef9f5] dark:bg-[#122624]'
                          : 'border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{engine.name}</span>
                        <span className="font-mono text-[11px] text-[#7b849e] dark:text-[#7684a3]">
                          {engine.id}
                        </span>
                      </div>
                      <p className="text-xs text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
                        {engine.summary}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Track Width (mm)
                  </label>
                  <input
                    type="number"
                    step={0.025}
                    min={0.1}
                    max={2.0}
                    value={autorouteConfig.trackWidthMm}
                    onChange={(e) =>
                      onChangeAutoroute({
                        ...autorouteConfig,
                        trackWidthMm: Math.max(0.1, Number(e.target.value) || 0.2),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Clearance (mm)
                  </label>
                  <input
                    type="number"
                    step={0.025}
                    min={0.1}
                    max={1.0}
                    value={autorouteConfig.clearanceMm}
                    onChange={(e) =>
                      onChangeAutoroute({
                        ...autorouteConfig,
                        clearanceMm: Math.max(0.1, Number(e.target.value) || 0.15),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#535c75] dark:text-[#a7b3cf] mb-1">
                    Via Drill (mm)
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0.15}
                    max={1.0}
                    value={autorouteConfig.viaDrillMm}
                    onChange={(e) =>
                      onChangeAutoroute({
                        ...autorouteConfig,
                        viaDrillMm: Math.max(0.15, Number(e.target.value) || 0.3),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autorouteConfig.prefer45Deg}
                      onChange={(e) =>
                        onChangeAutoroute({
                          ...autorouteConfig,
                          prefer45Deg: e.target.checked,
                        })
                      }
                      className="rounded border-[#cfd6e8]"
                    />
                    <span>45° Miter Bends</span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Live Edge.Cuts Preview + Mounting Holes */}
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-display font-semibold">Live Edge.Cuts Outline</span>
                <span className="font-mono text-xs text-[#7b849e] tabular-nums">
                  {edgeCuts.widthMm} × {edgeCuts.heightMm} mm
                </span>
              </div>

              <div className="rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b] p-4 flex items-center justify-center">
                <svg
                  viewBox={`-10 -10 ${edgeCuts.widthMm + 20} ${edgeCuts.heightMm + 20}`}
                  className="w-full max-h-60"
                >
                  <rect
                    x={0}
                    y={0}
                    width={edgeCuts.widthMm}
                    height={edgeCuts.heightMm}
                    rx={edgeCuts.cornerRadiusMm}
                    ry={edgeCuts.cornerRadiusMm}
                    fill={selectedMask.swatch}
                    fillOpacity={0.9}
                    stroke="#f0c975"
                    strokeWidth={0.8}
                  />
                  {edgeCuts.mountingHoles.map((hole) => (
                    <g key={hole.id}>
                      <circle
                        cx={hole.x}
                        cy={hole.y}
                        r={hole.padMm / 2}
                        fill="#d8b96b"
                      />
                      <circle
                        cx={hole.x}
                        cy={hole.y}
                        r={hole.drillMm / 2}
                        fill="#0b101b"
                      />
                    </g>
                  ))}
                  <text
                    x={edgeCuts.widthMm / 2}
                    y={edgeCuts.heightMm / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#edf1fb"
                    fontSize={Math.max(4, Math.min(8, edgeCuts.widthMm / 16))}
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.75}
                  >
                    {edgeCuts.layers}L · {edgeCuts.widthMm}×{edgeCuts.heightMm}mm
                  </text>
                </svg>
              </div>
            </div>

            <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-display font-semibold">
                  Mounting Holes ({edgeCuts.mountingHoles.length})
                </span>
                <button
                  type="button"
                  onClick={addMountingHole}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Hole</span>
                </button>
              </div>

              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {edgeCuts.mountingHoles.map((hole, idx) => (
                  <div
                    key={hole.id}
                    className="grid grid-cols-12 gap-2 items-center text-xs font-mono tabular-nums"
                  >
                    <span className="col-span-2 text-[#7b849e]">H{idx + 1}</span>
                    <input
                      type="number"
                      step={0.5}
                      value={hole.x}
                      onChange={(e) => updateHole(hole.id, 'x', Number(e.target.value))}
                      aria-label="X coordinate mm"
                      className="col-span-3 px-2 py-1 rounded border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                    />
                    <input
                      type="number"
                      step={0.5}
                      value={hole.y}
                      onChange={(e) => updateHole(hole.id, 'y', Number(e.target.value))}
                      aria-label="Y coordinate mm"
                      className="col-span-3 px-2 py-1 rounded border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                    />
                    <input
                      type="number"
                      step={0.1}
                      value={hole.drillMm}
                      onChange={(e) => updateHole(hole.id, 'drillMm', Number(e.target.value))}
                      aria-label="Drill diameter mm"
                      className="col-span-3 px-2 py-1 rounded border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
                    />
                    <button
                      type="button"
                      onClick={() => removeHole(hole.id)}
                      className="col-span-1 text-[#7b849e] hover:text-[#d9785f] flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
