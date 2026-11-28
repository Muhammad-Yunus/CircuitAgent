import React, { useEffect, useState } from 'react';
import {
  Box,
  Cpu,
  Download,
  FolderOpen,
  Layers,
  LogOut,
  Moon,
  Plus,
  Ruler,
  Send,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { AnalysesPanel } from './components/AnalysesPanel.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { EdgeCutsEditor } from './components/EdgeCutsEditor.tsx';
import { LibraryManager } from './components/LibraryManager.tsx';
import { Pcb3dViewport } from './components/Pcb3dViewport.tsx';
import { PcbBoardCanvas } from './components/PcbBoardCanvas.tsx';
import { SchematicCanvas } from './components/SchematicCanvas.tsx';
import {
  autorouteProject,
  downloadProjectBundle,
  fetchLibraries,
  fetchProjects,
  generateProject,
  removeProject,
  setAuthToken,
  setUnauthorizedHandler,
  updateProject,
} from './lib/api.ts';
import {
  AUTOROUTE_ENGINES,
  DEFAULT_AUTOROUTE_CONFIG,
  EDGE_CUT_PRESETS,
  PROMPT_TEMPLATES,
} from './lib/presets.ts';
import type {
  AutorouteConfig,
  BoardEdgeCuts,
  KiCadLibraryRecord,
  PcbFootprintInstance,
  PcbProject,
  PublicUser,
} from './types/pcb.ts';

type MainSection = 'studio' | 'edge-cuts' | 'libraries' | '3d' | 'analyses';
type StudioSubView = 'schematic' | 'placement' | 'routing';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [section, setSection] = useState<MainSection>('studio');
  const [studioView, setStudioView] = useState<StudioSubView>('schematic');

  const [projects, setProjects] = useState<PcbProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [libraries, setLibraries] = useState<KiCadLibraryRecord[]>([]);

  const [edgeCuts, setEdgeCuts] = useState<BoardEdgeCuts>(
    () => ({
      ...EDGE_CUT_PRESETS[0].edgeCuts,
      mountingHoles: EDGE_CUT_PRESETS[0].edgeCuts.mountingHoles.map((h) => ({ ...h })),
    })
  );
  const [autorouteConfig, setAutorouteConfig] = useState<AutorouteConfig>(
    () => ({ ...DEFAULT_AUTOROUTE_CONFIG })
  );
  const [prompt, setPrompt] = useState(PROMPT_TEMPLATES[0].prompt);
  const [generating, setGenerating] = useState(false);
  const [routing, setRouting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setProjects([]);
      setLibraries([]);
      setActiveProjectId(null);
      setAuthNotice('Your session expired or the server restarted. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const [loadedProjects, loadedLibs] = await Promise.all([
          fetchProjects(),
          fetchLibraries(),
        ]);
        if (cancelled) return;
        setProjects(loadedProjects);
        setLibraries(loadedLibs);
        if (loadedProjects[0]) {
          setActiveProjectId(loadedProjects[0].id);
          setEdgeCuts(loadedProjects[0].edgeCuts);
          setAutorouteConfig(loadedProjects[0].autorouteConfig);
        }
      } catch (err) {
        console.error('Failed loading workspace:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || generating) return;
    setError(null);
    setStatusNote(null);
    setGenerating(true);

    try {
      const res = await generateProject({
        prompt,
        edgeCuts,
        autorouteConfig,
      });
      setProjects((prev) => [res.project, ...prev]);
      setActiveProjectId(res.project.id);
      setSection('studio');
      setStudioView('routing');
      setStatusNote(`Generated via ${res.aiProvider}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate PCB design');
    } finally {
      setGenerating(false);
    }
  };

  const handleReroute = async (customEdgeCuts?: BoardEdgeCuts, customConfig?: AutorouteConfig) => {
    if (!activeProject || routing) return;
    setError(null);
    setRouting(true);
    try {
      const res = await autorouteProject(activeProject.id, {
        edgeCuts: customEdgeCuts || edgeCuts,
        autorouteConfig: customConfig || autorouteConfig,
        footprints: activeProject.footprints,
      });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      setStatusNote(`Routed ${res.project.traces.length} segments (${res.project.autorouteConfig.engine})`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Autorouting failed');
    } finally {
      setRouting(false);
    }
  };

  const handleUpdateFootprints = (nextFootprints: PcbFootprintInstance[]) => {
    if (!activeProject) return;
    const updated: PcbProject = { ...activeProject, footprints: nextFootprints };
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    updateProject(activeProject.id, { footprints: nextFootprints }).catch(() => {});
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await removeProject(projectId);
      const next = projects.filter((p) => p.id !== projectId);
      setProjects(next);
      if (activeProjectId === projectId) {
        setActiveProjectId(next[0]?.id || null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete project');
    }
  };

  const handleExportKiCad = async () => {
    if (!activeProject) return;
    setError(null);
    try {
      await downloadProjectBundle(activeProject.id, activeProject.name);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to export KiCad archive');
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setAuthNotice(null);
    setUser(null);
    setProjects([]);
    setLibraries([]);
    setActiveProjectId(null);
  };

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        initialNotice={authNotice}
        onAuthenticated={(u) => {
          setAuthNotice(null);
          setUser(u);
        }}
      />
    );
  }

  const totalLibSymbols = libraries.reduce((sum, l) => sum + l.symbolCount, 0);
  const totalLibFootprints = libraries.reduce((sum, l) => sum + l.footprintCount, 0);

  return (
    <div className="h-screen flex flex-col bg-[#f7f8fc] dark:bg-[#0b101b] text-[#1a2033] dark:text-[#edf1fb] overflow-hidden">
      {/* Top Bar Contract: Brand wordmark — 5 nav links — 1 primary action */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] shrink-0">
        <button
          type="button"
          onClick={() => setSection('studio')}
          className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 text-left"
        >
          CircuitAgent
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#535c75] dark:text-[#a7b3cf]">
          {(
            [
              ['studio', 'Design Studio'],
              ['edge-cuts', 'Edge.Cuts'],
              ['libraries', 'KiCad Vault'],
              ['3d', '3D & Stack-Up'],
              ['analyses', 'Analyses'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors ${
                section === id
                  ? 'border-[#5c76e0] dark:border-[#8ea5ff] text-[#1a2033] dark:text-white'
                  : 'border-transparent hover:text-[#1a2033] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={!activeProject}
            onClick={handleExportKiCad}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5c76e0] hover:bg-[#4c65cd] dark:bg-[#7b94f8] dark:hover:bg-[#6b84eb] text-white dark:text-[#0b101b] text-xs font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export KiCad</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Body */}
      <div className="flex-1 min-h-0 flex">
        {/* Left AI Architect & Board Sidebar */}
        <aside className="w-80 border-r border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] flex flex-col shrink-0 overflow-hidden">
          {/* Account & Theme Controls */}
          <div className="px-4 py-3 border-b border-[#e2e6f2] dark:border-[#232e46] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{user.name}</div>
              <div className="text-[11px] text-[#7b849e] dark:text-[#7684a3] truncate">
                {user.email}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                title="Toggle Light / Dark Theme"
                className="p-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign Out"
                className="p-1.5 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#fdf2f0] dark:hover:bg-[#2a1719] text-[#535c75] hover:text-[#d9785f]"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* AI Agent Synthesis Composer */}
          <form onSubmit={handleGenerate} className="p-4 border-b border-[#e2e6f2] dark:border-[#232e46] space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#5c76e0] dark:text-[#8ea5ff]" />
                <span>AI Hardware Agent</span>
              </span>
              <button
                type="button"
                onClick={() => setSection('edge-cuts')}
                className="text-[11px] text-[#5c76e0] dark:text-[#8ea5ff] hover:underline font-mono tabular-nums"
              >
                {edgeCuts.widthMm}×{edgeCuts.heightMm}mm · {edgeCuts.layers}L
              </button>
            </div>

            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe MCU, sensors, power rails, interfaces, and constraints..."
              className="w-full p-2.5 text-xs rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b] resize-none focus:outline-none focus:ring-2 focus:ring-[#5c76e0]/40"
            />

            {/* Quick Engine Picker */}
            <div>
              <label className="block text-[11px] text-[#7b849e] dark:text-[#7684a3] mb-1">
                Autoroute Engine
              </label>
              <select
                value={autorouteConfig.engine}
                onChange={(e) =>
                  setAutorouteConfig((prev) => ({
                    ...prev,
                    engine: e.target.value as AutorouteConfig['engine'],
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0b101b]"
              >
                {AUTOROUTE_ENGINES.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Uploaded Library Summary */}
            <div className="flex items-center justify-between text-[11px] text-[#535c75] dark:text-[#a7b3cf]">
              <span className="tabular-nums">
                Vault: {totalLibSymbols} sym · {totalLibFootprints} mod
              </span>
              <button
                type="button"
                onClick={() => setSection('libraries')}
                className="text-[#5c76e0] dark:text-[#8ea5ff] hover:underline"
              >
                Upload ZIP
              </button>
            </div>

            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#379c7d] hover:bg-[#2d856a] dark:bg-[#74d9b8] dark:hover:bg-[#5ec6a4] text-white dark:text-[#0b101b] text-xs font-semibold transition-colors disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{generating ? 'Synthesizing PCB...' : 'Generate Schematic & PCB'}</span>
            </button>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {PROMPT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.title}
                  type="button"
                  onClick={() => setPrompt(tpl.prompt)}
                  className="text-left text-[11px] text-[#535c75] dark:text-[#a7b3cf] hover:text-[#1a2033] dark:hover:text-white underline decoration-[#cfd6e8] dark:decoration-[#2c3957] truncate max-w-full"
                >
                  Use: {tpl.title}
                </button>
              ))}
            </div>
          </form>

          {/* Saved Projects List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#7b849e] dark:text-[#7684a3] mb-1">
              <span>Board Projects ({projects.length})</span>
              <button
                type="button"
                onClick={() => setSection('edge-cuts')}
                className="flex items-center gap-1 text-[#5c76e0] dark:text-[#8ea5ff] hover:underline"
              >
                <Plus className="w-3 h-3" />
                <span>Setup Edge.Cuts</span>
              </button>
            </div>

            {projects.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-[#e2e6f2] dark:border-[#232e46] text-xs text-[#7b849e] text-center">
                Configure Edge.Cuts and click Generate Schematic &amp; PCB above.
              </div>
            ) : (
              projects.map((proj) => {
                const active = proj.id === activeProject?.id;
                return (
                  <div
                    key={proj.id}
                    onClick={() => {
                      setActiveProjectId(proj.id);
                      setEdgeCuts(proj.edgeCuts);
                      setAutorouteConfig(proj.autorouteConfig);
                    }}
                    className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                      active
                        ? 'border-[#5c76e0] dark:border-[#8ea5ff] bg-[#f1f4fd] dark:bg-[#182238]'
                        : 'border-[#e2e6f2] dark:border-[#232e46] hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium text-xs truncate">{proj.name}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteProject(proj.id);
                        }}
                        className="text-[#7b849e] hover:text-[#d9785f] shrink-0"
                        title="Delete project"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-[#7b849e] dark:text-[#7684a3] mt-1 tabular-nums">
                      {proj.edgeCuts.widthMm}×{proj.edgeCuts.heightMm}mm · {proj.edgeCuts.layers}L ·{' '}
                      {proj.metrics.footprintCount} parts
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Right Viewport */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Mobile Section Strip & Error / Status Notices */}
          <div className="md:hidden flex items-center gap-2 px-4 py-2 border-b border-[#e2e6f2] dark:border-[#232e46] overflow-x-auto text-xs">
            {(
              [
                ['studio', 'Studio'],
                ['edge-cuts', 'Edge.Cuts'],
                ['libraries', 'Vault'],
                ['3d', '3D'],
                ['analyses', 'Analyses'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`px-2.5 py-1 rounded-md whitespace-nowrap ${
                  section === id
                    ? 'bg-[#5c76e0] text-white'
                    : 'text-[#535c75] dark:text-[#a7b3cf]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(error || statusNote) && (
            <div
              className={`px-5 py-2 text-xs flex items-center justify-between border-b border-[#e2e6f2] dark:border-[#232e46] ${
                error
                  ? 'bg-[#fdf2f0] dark:bg-[#2a1719] text-[#b54537] dark:text-[#f4a48e]'
                  : 'bg-[#eef9f5] dark:bg-[#122624] text-[#28785f] dark:text-[#74d9b8]'
              }`}
            >
              <span>{error || statusNote}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStatusNote(null);
                }}
                className="underline ml-4"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Active Section Content */}
          {section === 'edge-cuts' ? (
            <EdgeCutsEditor
              edgeCuts={edgeCuts}
              autorouteConfig={autorouteConfig}
              onChangeEdgeCuts={setEdgeCuts}
              onChangeAutoroute={setAutorouteConfig}
              onApplyToProject={() => handleReroute(edgeCuts, autorouteConfig)}
              hasActiveProject={Boolean(activeProject)}
              isBusy={routing}
            />
          ) : section === 'libraries' ? (
            <LibraryManager libraries={libraries} onLibrariesChange={setLibraries} />
          ) : !activeProject ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-lg w-full rounded-2xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-8 text-center space-y-5">
                <div className="w-12 h-12 rounded-xl bg-[#eff2f9] dark:bg-[#1a2337] text-[#5c76e0] dark:text-[#8ea5ff] flex items-center justify-center mx-auto">
                  <Cpu className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold">
                    Ready to Design Your PCB
                  </h2>
                  <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] mt-1.5">
                    Start by configuring your board <span className="font-mono">Edge.Cuts</span>,
                    optionally upload your KiCad symbols &amp; footprints in ZIP, and run the AI
                    Hardware Agent from the left panel.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSection('edge-cuts')}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>Configure Edge.Cuts</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('libraries')}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium hover:bg-[#f7f8fc] dark:hover:bg-[#1a2337]"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Upload KiCad ZIP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerate()}
                    disabled={generating}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5c76e0] hover:bg-[#4c65cd] dark:bg-[#7b94f8] dark:hover:bg-[#6b84eb] text-white dark:text-[#0b101b] text-xs font-semibold"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{generating ? 'Synthesizing...' : 'Generate Sample Board'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : section === '3d' ? (
            <Pcb3dViewport project={activeProject} theme={theme} />
          ) : section === 'analyses' ? (
            <AnalysesPanel project={activeProject} />
          ) : (
            /* Design Studio Sub-Views (Schematic / Placement / Routing) */
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-5 py-2.5 border-b border-[#e2e6f2] dark:border-[#232e46] bg-[#f7f8fc] dark:bg-[#0e1422] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#e8ecf6] dark:bg-[#161f33]">
                  {(
                    [
                      ['schematic', 'Schematic', Cpu],
                      ['placement', 'Placement & Airwires', SlidersHorizontal],
                      ['routing', 'PCB Autorouting', Layers],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setStudioView(id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        studioView === id
                          ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                          : 'text-[#535c75] dark:text-[#a7b3cf]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3 text-xs text-[#535c75] dark:text-[#a7b3cf]">
                  <button
                    type="button"
                    onClick={() => setSection('3d')}
                    className="flex items-center gap-1.5 hover:text-[#1a2033] dark:hover:text-white"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Open 3D &amp; Stack-Up</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0">
                {studioView === 'schematic' ? (
                  <SchematicCanvas project={activeProject} />
                ) : (
                  <PcbBoardCanvas
                    project={activeProject}
                    mode={studioView === 'placement' ? 'placement' : 'routing'}
                    onUpdateFootprints={handleUpdateFootprints}
                    onReroute={() => handleReroute()}
                    isRouting={routing}
                  />
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
