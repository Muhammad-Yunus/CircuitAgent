import React, { useMemo, useState } from 'react';
import { Check, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type { PcbProject } from '../types/pcb.ts';

interface SchematicCanvasProps {
  project: PcbProject;
}

export function SchematicCanvas({ project }: SchematicCanvasProps) {
  const [selectedSheetId, setSelectedSheetId] = useState<string>(
    project.sheets[0]?.id || 'sheet-1'
  );
  const [zoom, setZoom] = useState(1);
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);

  const activeSheet =
    project.sheets.find((s) => s.id === selectedSheetId) || project.sheets[0];

  const sheetComponents = useMemo(
    () => project.schematicComponents.filter((c) => c.sheetId === activeSheet?.id),
    [project.schematicComponents, activeSheet?.id]
  );

  const sheetWires = useMemo(
    () => project.schematicWires.filter((w) => w.sheetId === activeSheet?.id),
    [project.schematicWires, activeSheet?.id]
  );

  const sheetLabels = useMemo(
    () => project.schematicLabels.filter((l) => l.sheetId === activeSheet?.id),
    [project.schematicLabels, activeSheet?.id]
  );

  const selectedComp = sheetComponents.find((c) => c.id === selectedCompId) || null;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Top summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 border-b border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a]">
        <div className="flex items-center gap-4 text-xs tabular-nums">
          <span className="font-display font-semibold text-sm text-[#1a2033] dark:text-[#edf1fb]">
            {activeSheet ? `Sheet ${activeSheet.index}: ${activeSheet.title}` : 'Schematic'}
          </span>
          <span aria-hidden="true" className="text-[#cfd6e8] dark:text-[#2c3957]">
            |
          </span>
          <span className="font-mono text-[#535c75] dark:text-[#a7b3cf]">
            {project.metrics.sheetCount} SHEETS
          </span>
          <span className="font-mono text-[#535c75] dark:text-[#a7b3cf]">
            {project.metrics.partCount} PARTS
          </span>
          <span className="font-mono text-[#535c75] dark:text-[#a7b3cf]">
            {project.metrics.netCount} NETS
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-xs px-2 tabular-nums text-[#535c75] dark:text-[#a7b3cf]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
            title="Reset zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main split: Sheet thumbnails + Interactive Schematic SVG */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* Sheet Thumbnails Rail */}
        <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0e1422] p-4 overflow-y-auto space-y-3">
          <div className="text-xs font-medium text-[#7b849e] dark:text-[#7684a3]">
            Schematic Sheets
          </div>
          {project.sheets.map((sheet) => {
            const active = sheet.id === activeSheet?.id;
            const comps = project.schematicComponents.filter((c) => c.sheetId === sheet.id);
            return (
              <button
                key={sheet.id}
                type="button"
                onClick={() => {
                  setSelectedSheetId(sheet.id);
                  setSelectedCompId(null);
                }}
                className={`w-full text-left rounded-xl border p-3 transition-colors ${
                  active
                    ? 'border-[#d9785f] dark:border-[#f4a48e] bg-white dark:bg-[#151e31]'
                    : 'border-[#e2e6f2] dark:border-[#232e46] bg-white/70 dark:bg-[#131a2a] hover:bg-white dark:hover:bg-[#182136]'
                }`}
              >
                <div className="aspect-[16/10] rounded-md bg-[#eef2fa] dark:bg-[#0b101b] border border-[#e2e6f2] dark:border-[#232e46] mb-2.5 p-2 relative overflow-hidden">
                  <svg viewBox="0 0 420 260" className="w-full h-full">
                    {comps.map((c) => (
                      <rect
                        key={c.id}
                        x={c.x - 16}
                        y={c.y - 12}
                        width={32}
                        height={24}
                        rx={2}
                        className="fill-[#e8c170]/30 stroke-[#74d9b8]"
                        strokeWidth={2}
                      />
                    ))}
                  </svg>
                  <span className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full bg-[#379c7d] dark:bg-[#74d9b8] text-white dark:text-[#0b101b] flex items-center justify-center">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                </div>
                <div className="text-xs font-semibold truncate">
                  {sheet.index}. {sheet.title}
                </div>
                <div className="text-[11px] text-[#7b849e] dark:text-[#7684a3] mt-0.5 tabular-nums">
                  {sheet.partCount} parts · {sheet.netCount} nets
                </div>
              </button>
            );
          })}
        </div>

        {/* Schematic SVG Viewport */}
        <div className="lg:col-span-9 relative bg-[#fbfcff] dark:bg-[#0b111e] overflow-auto">
          <div
            className="min-w-full min-h-full flex items-center justify-center p-6"
            style={{
              backgroundImage:
                'radial-gradient(circle, rgba(130, 145, 180, 0.22) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            <svg
              viewBox="0 0 440 310"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className="w-full max-w-4xl rounded-xl border border-[#dfe4f0] dark:border-[#263450] bg-white/90 dark:bg-[#0d1526] transition-transform duration-150"
            >
              {/* Title Block Frame */}
              <rect
                x={8}
                y={8}
                width={424}
                height={294}
                fill="none"
                className="stroke-[#cbd3e6] dark:stroke-[#2b3b5c]"
                strokeWidth={0.8}
              />

              {/* Wires */}
              {sheetWires.map((wire) => (
                <polyline
                  key={wire.id}
                  fill="none"
                  className="stroke-[#379c7d] dark:stroke-[#74d9b8]"
                  strokeWidth={1.1}
                  points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')}
                />
              ))}

              {/* Net Labels & Power Flags */}
              {sheetLabels.map((lbl) => (
                <g key={lbl.id}>
                  {lbl.kind === 'power' ? (
                    <g>
                      <polygon
                        points={`${lbl.x},${lbl.y - 5} ${lbl.x - 3},${lbl.y} ${lbl.x + 3},${lbl.y}`}
                        fill="none"
                        className="stroke-[#c9912b] dark:stroke-[#f0c975]"
                        strokeWidth={0.9}
                      />
                      <text
                        x={lbl.x}
                        y={lbl.y - 7}
                        textAnchor="middle"
                        fontSize={5.2}
                        className="fill-[#c9912b] dark:fill-[#f0c975] font-mono"
                      >
                        {lbl.name}
                      </text>
                    </g>
                  ) : lbl.kind === 'gnd' ? (
                    <g>
                      <line
                        x1={lbl.x - 4}
                        y1={lbl.y + 3}
                        x2={lbl.x + 4}
                        y2={lbl.y + 3}
                        className="stroke-[#535c75] dark:stroke-[#a7b3cf]"
                        strokeWidth={0.9}
                      />
                      <line
                        x1={lbl.x - 2.2}
                        y1={lbl.y + 5}
                        x2={lbl.x + 2.2}
                        y2={lbl.y + 5}
                        className="stroke-[#535c75] dark:stroke-[#a7b3cf]"
                        strokeWidth={0.9}
                      />
                      <text
                        x={lbl.x}
                        y={lbl.y + 10.5}
                        textAnchor="middle"
                        fontSize={4.8}
                        className="fill-[#7b849e] dark:fill-[#7684a3] font-mono"
                      >
                        GND
                      </text>
                    </g>
                  ) : (
                    <g>
                      <rect
                        x={lbl.x - 16}
                        y={lbl.y - 4}
                        width={32}
                        height={8}
                        rx={1.5}
                        className="fill-[#eef2fa] dark:fill-[#162038] stroke-[#5c76e0] dark:stroke-[#8ea5ff]"
                        strokeWidth={0.6}
                      />
                      <text
                        x={lbl.x}
                        y={lbl.y + 1.6}
                        textAnchor="middle"
                        fontSize={4.4}
                        className="fill-[#1a2033] dark:fill-[#edf1fb] font-mono"
                      >
                        {lbl.name}
                      </text>
                    </g>
                  )}
                </g>
              ))}

              {/* Components */}
              {sheetComponents.map((comp) => {
                const isSelected = selectedCompId === comp.id;
                const boxH = Math.max(24, Math.ceil(comp.pins.length / 2) * 10 + 10);
                return (
                  <g
                    key={comp.id}
                    onClick={() => setSelectedCompId(comp.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={comp.x - 22}
                      y={comp.y - boxH / 2}
                      width={44}
                      height={boxH}
                      rx={2.5}
                      className={`${
                        isSelected
                          ? 'fill-[#f4a48e]/25 stroke-[#d9785f] dark:stroke-[#f4a48e]'
                          : 'fill-[#f0c975]/18 stroke-[#c9912b] dark:stroke-[#f0c975]'
                      }`}
                      strokeWidth={isSelected ? 1.5 : 1}
                    />
                    <text
                      x={comp.x}
                      y={comp.y - boxH / 2 - 3.5}
                      textAnchor="middle"
                      fontSize={6.5}
                      fontWeight={600}
                      className="fill-[#5c76e0] dark:fill-[#8ea5ff] font-mono"
                    >
                      {comp.ref}
                    </text>
                    <text
                      x={comp.x}
                      y={comp.y + boxH / 2 + 7.5}
                      textAnchor="middle"
                      fontSize={5.5}
                      className="fill-[#1a2033] dark:fill-[#edf1fb] font-mono"
                    >
                      {comp.value}
                    </text>

                    {comp.pins.map((pin, idx) => {
                      const isLeft = idx % 2 === 0;
                      return (
                        <g key={`${comp.id}-${pin.number}`}>
                          <circle
                            cx={pin.x}
                            cy={pin.y}
                            r={1.3}
                            className="fill-[#379c7d] dark:fill-[#74d9b8]"
                          />
                          <text
                            x={isLeft ? pin.x + 2.5 : pin.x - 2.5}
                            y={pin.y + 1.5}
                            textAnchor={isLeft ? 'start' : 'end'}
                            fontSize={3.8}
                            className="fill-[#535c75] dark:fill-[#a7b3cf] font-mono"
                          >
                            {pin.name.slice(0, 7)}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* KiCad Sheet Title Block */}
              <g transform="translate(275, 272)">
                <rect
                  x={0}
                  y={0}
                  width={150}
                  height={24}
                  className="fill-[#f7f8fc] dark:fill-[#111a2e] stroke-[#cbd3e6] dark:stroke-[#2b3b5c]"
                  strokeWidth={0.7}
                />
                <text
                  x={6}
                  y={10}
                  fontSize={5.5}
                  fontWeight={600}
                  className="fill-[#1a2033] dark:fill-[#edf1fb] font-mono"
                >
                  {project.name.slice(0, 32)}
                </text>
                <text
                  x={6}
                  y={19}
                  fontSize={4.8}
                  className="fill-[#7b849e] dark:fill-[#7684a3] font-mono"
                >
                  Sheet {activeSheet?.index}/{project.sheets.length} · {activeSheet?.title}
                </text>
              </g>
            </svg>
          </div>

          {selectedComp && (
            <div className="absolute bottom-4 right-4 max-w-xs rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-4 shadow-md text-xs">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-mono font-semibold text-[#5c76e0] dark:text-[#8ea5ff]">
                  {selectedComp.ref} · {selectedComp.value}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCompId(null)}
                  className="text-[#7b849e] hover:text-[#1a2033] dark:hover:text-white"
                >
                  Close
                </button>
              </div>
              <div className="text-[#535c75] dark:text-[#a7b3cf] font-mono text-[11px] break-all">
                Sym: {selectedComp.symbolName}
              </div>
              <div className="text-[#535c75] dark:text-[#a7b3cf] font-mono text-[11px] break-all mt-0.5">
                FP: {selectedComp.footprint}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Commit History Footer Strip */}
      <div className="px-5 py-2.5 border-t border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] flex items-center gap-6 overflow-x-auto text-xs font-mono">
        {project.commits.slice(-3).map((c) => (
          <div key={c.hash} className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="text-[#c9912b] dark:text-[#f0c975]">{c.hash}</span>
            <span className="text-[#535c75] dark:text-[#a7b3cf]">{c.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
