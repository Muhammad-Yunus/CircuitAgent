import React from 'react';
import type { PcbProject } from '../types/pcb.ts';

interface AnalysesPanelProps {
  project: PcbProject;
}

export function AnalysesPanel({ project }: AnalysesPanelProps) {
  const { spice, ibis, sta } = project;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Pre-Order Electrical &amp; Timing Analyses
          </h2>
          <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
            Simulated SPICE frequency peaking, IBIS series termination damping, and Static Timing
            Analysis (STA) derived from the active routed PCB netlist.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* SPICE Simulation Card */}
          <div className="lg:col-span-6 rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <div className="font-display text-lg font-semibold text-[#d9785f] dark:text-[#f4a48e]">
                  SPICE
                </div>
                <div className="text-xs text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
                  {spice.subtitle}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-2xl font-semibold tabular-nums">
                  {spice.summaryValue}
                </div>
                <div className="text-[11px] text-[#7b849e] dark:text-[#7684a3]">
                  at {spice.chosenValue}
                </div>
              </div>
            </div>

            <svg viewBox="0 0 420 200" className="w-full h-52">
              {/* Grid lines */}
              {[0, 0.5, 1.0].map((val) => {
                const y = 165 - val * 120;
                return (
                  <g key={val}>
                    <line
                      x1={42}
                      y1={y}
                      x2={400}
                      y2={y}
                      className="stroke-[#e2e6f2] dark:stroke-[#232e46]"
                      strokeWidth={1}
                    />
                    <text
                      x={34}
                      y={y + 3}
                      textAnchor="end"
                      fontSize={9}
                      className="fill-[#7b849e] font-mono"
                    >
                      {val.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* X labels */}
              {[4.7, 5.6, 6.8, 8.2].map((cap, idx) => {
                const x = 60 + idx * 105;
                return (
                  <g key={cap}>
                    {cap === 6.8 && (
                      <line
                        x1={x}
                        y1={20}
                        x2={x}
                        y2={165}
                        stroke="#7b849e"
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                    )}
                    <text
                      x={x}
                      y={184}
                      textAnchor="middle"
                      fontSize={9}
                      className="fill-[#7b849e] font-mono"
                    >
                      {cap} pF
                    </text>
                  </g>
                );
              })}

              {/* Curves */}
              {spice.curves.map((curve) => {
                const pts = curve.points
                  .map((pt, idx) => {
                    const x = 60 + idx * 105;
                    const y = 165 - pt.y * 120;
                    return `${x},${y}`;
                  })
                  .join(' ');
                return (
                  <g key={curve.label}>
                    <polyline
                      fill="none"
                      stroke={curve.color}
                      strokeWidth={2.2}
                      points={pts}
                    />
                    {curve.points.map((pt, idx) => (
                      <circle
                        key={idx}
                        cx={60 + idx * 105}
                        cy={165 - pt.y * 120}
                        r={3.5}
                        fill={curve.color}
                      />
                    ))}
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap gap-4 text-xs text-[#535c75] dark:text-[#a7b3cf]">
              {spice.curves.map((c) => (
                <span key={c.label} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                  <span>{c.label}</span>
                </span>
              ))}
            </div>
          </div>

          {/* STA Slack Card */}
          <div className="lg:col-span-6 rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <div className="font-display text-lg font-semibold text-[#379c7d] dark:text-[#74d9b8]">
                  STA Timing
                </div>
                <div className="text-xs text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
                  {sta.subtitle}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-2xl font-semibold tabular-nums">
                  {sta.minSlackNs} ns
                </div>
                <div className="text-[11px] text-[#7b849e] dark:text-[#7684a3]">
                  Smallest slack ({sta.totalNetsChecked} nets)
                </div>
              </div>
            </div>

            <svg viewBox="0 0 420 200" className="w-full h-52">
              <line
                x1={38}
                y1={96}
                x2={402}
                y2={96}
                className="stroke-[#cbd3e6] dark:stroke-[#2b3b5c]"
                strokeWidth={1}
              />
              <text x={32} y={34} textAnchor="end" fontSize={8.5} className="fill-[#7b849e] font-mono">
                +1.0
              </text>
              <text x={32} y={99} textAnchor="end" fontSize={8.5} className="fill-[#7b849e] font-mono">
                0.0
              </text>
              <text x={32} y={162} textAnchor="end" fontSize={8.5} className="fill-[#7b849e] font-mono">
                -1.0
              </text>

              {sta.lanes.map((lane, idx) => {
                const x = 48 + idx * 29;
                const setupH = lane.setupNs * 62;
                const holdH = lane.holdNs * 62;
                const isMin = lane.holdNs === sta.minSlackNs || lane.setupNs === sta.minSlackNs;
                return (
                  <g key={lane.lane}>
                    <rect
                      x={x}
                      y={96 - setupH}
                      width={18}
                      height={setupH}
                      rx={2}
                      fill="#8ea5ff"
                    />
                    <rect
                      x={x}
                      y={96}
                      width={18}
                      height={holdH}
                      rx={2}
                      fill="#f4a48e"
                      stroke={isMin ? '#edf1fb' : 'none'}
                      strokeWidth={isMin ? 1.5 : 0}
                    />
                    <text
                      x={x + 9}
                      y={184}
                      textAnchor="middle"
                      fontSize={8.5}
                      className="fill-[#7b849e] font-mono"
                    >
                      {lane.lane}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="flex items-center gap-5 text-xs text-[#535c75] dark:text-[#a7b3cf]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#8ea5ff]" />
                <span>Setup slack (ns)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#f4a48e]" />
                <span>Hold slack (ns)</span>
              </span>
            </div>
          </div>

          {/* IBIS Card */}
          <div className="lg:col-span-12 rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-6 flex flex-wrap items-center justify-between gap-6">
            <div>
              <div className="font-display text-lg font-semibold text-[#5c76e0] dark:text-[#8ea5ff]">
                IBIS Signal Integrity
              </div>
              <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] mt-1">
                {ibis.summaryText}
              </p>
            </div>
            <div className="flex items-center gap-8 font-mono tabular-nums">
              <div>
                <div className="text-xs text-[#7b849e]">Series Damping</div>
                <div className="text-xl font-semibold">{ibis.seriesResistorOhm} Ω</div>
              </div>
              <div>
                <div className="text-xs text-[#7b849e]">Unterminated Overshoot</div>
                <div className="text-xl font-semibold text-[#d9785f] dark:text-[#f4a48e]">
                  {ibis.overshootBeforeV} V
                </div>
              </div>
              <div>
                <div className="text-xs text-[#7b849e]">Damped Overshoot</div>
                <div className="text-xl font-semibold text-[#379c7d] dark:text-[#74d9b8]">
                  {ibis.overshootAfterV} V
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
