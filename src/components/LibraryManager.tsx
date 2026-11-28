import React, { useRef, useState } from 'react';
import { Archive, Box, CheckCircle2, Cpu, FileCode2, Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  removeLibrary,
  uploadLibraryWithProgress,
  type UploadProgressState,
} from '../lib/api.ts';
import type { KiCadLibraryRecord } from '../types/pcb.ts';

interface LibraryManagerProps {
  libraries: KiCadLibraryRecord[];
  onLibrariesChange: (next: KiCadLibraryRecord[]) => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${bytes} B`;
}

function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'Calculating...';
  if (seconds < 60) return `${seconds}s remaining`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s remaining`;
}

export function LibraryManager({ libraries, onLibrariesChange }: LibraryManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [uploading, setUploading] = useState(false);
  const [queueInfo, setQueueInfo] = useState<{ index: number; total: number } | null>(null);
  const [progress, setProgress] = useState<UploadProgressState | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLibId, setSelectedLibId] = useState<string | null>(libraries[0]?.id || null);
  const [activeTab, setActiveTab] = useState<'symbols' | 'footprints'>('symbols');

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || uploading) return;
    setError(null);
    setUploading(true);

    const files = Array.from(fileList);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let currentLibs = [...libraries];

    try {
      for (let i = 0; i < files.length; i++) {
        if (controller.signal.aborted) break;
        const file = files[i];
        setQueueInfo({ index: i + 1, total: files.length });

        const uploadedRecord = await uploadLibraryWithProgress(
          file,
          (state) => setProgress(state),
          controller.signal
        );

        currentLibs = [uploadedRecord, ...currentLibs];
        onLibrariesChange(currentLibs);
        setSelectedLibId(uploadedRecord.id);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'Upload cancelled') {
        setError('Upload cancelled by user.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to parse KiCad library upload');
      }
    } finally {
      setUploading(false);
      setQueueInfo(null);
      abortControllerRef.current = null;
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleCancelUpload = () => {
    abortControllerRef.current?.abort();
  };

  const handleDelete = async (id: string) => {
    try {
      await removeLibrary(id);
      const next = libraries.filter((l) => l.id !== id);
      onLibrariesChange(next);
      if (selectedLibId === id) {
        setSelectedLibId(next[0]?.id || null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete library');
    }
  };

  const selectedLib = libraries.find((l) => l.id === selectedLibId) || libraries[0] || null;
  const totalSymbols = libraries.reduce((sum, l) => sum + l.symbolCount, 0);
  const totalFootprints = libraries.reduce((sum, l) => sum + l.footprintCount, 0);

  const phaseLabel = (() => {
    if (!progress) return '';
    switch (progress.phase) {
      case 'uploading':
        return `Uploading chunks (${progress.uploadPercent}%)`;
      case 'parsing':
        return `Scanning ZIP & parsing KiCad files (${progress.scannedEntries.toLocaleString()} / ${progress.totalEntries.toLocaleString()} entries)`;
      case 'storing':
        return `Archiving to storage vault (${progress.storePercent}%)`;
      case 'indexing':
        return 'Saving symbol & footprint index to database...';
      case 'completed':
        return 'Upload and indexing complete';
    }
  })();

  return (
    <div className="h-full flex flex-col gap-6 p-6 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">
            KiCad Symbol &amp; Footprint Vault
          </h2>
          <p className="text-sm text-[#535c75] dark:text-[#a7b3cf] mt-0.5">
            Upload bulk <span className="font-mono">.zip</span> archives (up to 2.5 GB) or
            individual <span className="font-mono">.kicad_sym</span> /{' '}
            <span className="font-mono">.kicad_mod</span> files via chunked streaming.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-[#535c75] dark:text-[#a7b3cf] tabular-nums">
          <span>{libraries.length} Libraries</span>
          <span aria-hidden="true">·</span>
          <span>{totalSymbols.toLocaleString()} Symbols</span>
          <span aria-hidden="true">·</span>
          <span>{totalFootprints.toLocaleString()} Footprints</span>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!uploading) handleFiles(e.dataTransfer.files);
        }}
        onClick={() => {
          if (!uploading) fileInputRef.current?.click();
        }}
        className={`rounded-xl border border-dashed p-7 text-center transition-colors ${
          uploading
            ? 'cursor-default border-[#cfd6e8] dark:border-[#2c3957] bg-white/70 dark:bg-[#131a2a]/70'
            : dragOver
            ? 'cursor-pointer border-[#5c76e0] bg-[#edf1fd] dark:border-[#8ea5ff] dark:bg-[#1a243d]'
            : 'cursor-pointer border-[#cfd6e8] dark:border-[#2c3957] bg-white dark:bg-[#131a2a] hover:border-[#5c76e0] dark:hover:border-[#8ea5ff]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".zip,.kicad_sym,.kicad_mod"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <div className="w-11 h-11 rounded-xl bg-[#eff2f9] dark:bg-[#1a2337] text-[#5c76e0] dark:text-[#8ea5ff] flex items-center justify-center mx-auto mb-3">
          {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
        </div>
        <div className="font-display font-semibold text-sm">
          {uploading
            ? 'Upload & Indexing in Progress'
            : 'Drop KiCad .zip bundle, .kicad_sym, or .kicad_mod files here'}
        </div>
        <p className="text-xs text-[#7b849e] dark:text-[#7684a3] mt-1">
          Chunked 2 MB streaming with automatic retry supports large KiCad archives,
          <span className="font-mono"> .kicad_sym</span>, and{' '}
          <span className="font-mono">.kicad_mod</span> files reliably.
        </p>
      </div>

      {/* Live Multi-Phase Progress Card */}
      {progress && (uploading || progress.phase === 'completed') && (
        <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {progress.phase === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#379c7d] dark:text-[#74d9b8] shrink-0" />
                ) : (
                  <Loader2 className="w-4 h-4 text-[#5c76e0] dark:text-[#8ea5ff] animate-spin shrink-0" />
                )}
                <span className="font-mono text-xs font-semibold truncate">
                  {progress.fileName}
                </span>
                {queueInfo && queueInfo.total > 1 && (
                  <span className="text-xs text-[#7b849e] tabular-nums">
                    ({queueInfo.index}/{queueInfo.total})
                  </span>
                )}
              </div>
              <div className="text-xs text-[#535c75] dark:text-[#a7b3cf] mt-1">
                {phaseLabel}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono text-sm font-semibold tabular-nums text-[#5c76e0] dark:text-[#8ea5ff]">
                {progress.overallPercent}%
              </span>
              {uploading ? (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] text-xs font-medium text-[#b54537] dark:text-[#f4a48e] hover:bg-[#fdf2f0] dark:hover:bg-[#2a1719]"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setProgress(null)}
                  className="text-xs text-[#7b849e] hover:text-[#1a2033] dark:hover:text-white"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-2.5 w-full rounded-full bg-[#eff2f9] dark:bg-[#1a2337] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                progress.phase === 'completed'
                  ? 'bg-[#379c7d] dark:bg-[#74d9b8]'
                  : 'bg-[#5c76e0] dark:bg-[#8ea5ff]'
              }`}
              style={{ width: `${progress.overallPercent}%` }}
            />
          </div>

          {/* Detailed Telemetry Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-[#7b849e] dark:text-[#7684a3] tabular-nums">
            <div>
              {formatBytes(progress.loadedBytes)} / {formatBytes(progress.totalBytes)}
              {progress.phase === 'uploading' && progress.speedMbps > 0 && (
                <span>
                  {' '}
                  · {progress.speedMbps} MB/s · {formatEta(progress.etaSeconds)}
                </span>
              )}
            </div>

            {(progress.symbolCount > 0 ||
              progress.footprintCount > 0 ||
              progress.modelCount > 0) && (
              <div className="text-[#535c75] dark:text-[#a7b3cf]">
                Found: {progress.symbolCount.toLocaleString()} sym ·{' '}
                {progress.footprintCount.toLocaleString()} mod ·{' '}
                {progress.modelCount.toLocaleString()} 3D
              </div>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-lg border border-[#e8b4aa] dark:border-[#703b35] bg-[#fdf2f0] dark:bg-[#2a1719] text-xs text-[#b54537] dark:text-[#f4a48e]">
          {error}
        </div>
      )}

      {libraries.length === 0 ? (
        <div className="rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] p-10 text-center">
          <Archive className="w-8 h-8 text-[#7b849e] mx-auto mb-3" />
          <div className="font-medium text-sm">No custom KiCad libraries uploaded yet</div>
          <p className="text-xs text-[#7b849e] dark:text-[#7684a3] mt-1 max-w-md mx-auto">
            Upload a ZIP archive containing your project&apos;s KiCad symbols and footprints, or
            generate boards directly using built-in KiCad 8 standard libraries.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 flex-1">
          {/* Library list */}
          <div className="lg:col-span-4 space-y-2.5 overflow-y-auto pr-1">
            {libraries.map((lib) => {
              const active = selectedLib?.id === lib.id;
              return (
                <div
                  key={lib.id}
                  onClick={() => setSelectedLibId(lib.id)}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    active
                      ? 'border-[#5c76e0] dark:border-[#8ea5ff] bg-[#f1f4fd] dark:bg-[#182238]'
                      : 'border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] hover:bg-[#f7f8fc] dark:hover:bg-[#172033]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">{lib.name}</div>
                      <div className="text-xs font-mono text-[#7b849e] dark:text-[#7684a3] truncate mt-0.5">
                        {lib.sourceFileName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(lib.id);
                      }}
                      title="Delete library"
                      className="p-1.5 rounded-lg text-[#7b849e] hover:text-[#d9785f] hover:bg-white/60 dark:hover:bg-[#1a2337] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#535c75] dark:text-[#a7b3cf] mt-3 tabular-nums">
                    <span>{lib.symbolCount.toLocaleString()} sym</span>
                    <span aria-hidden="true">·</span>
                    <span>{lib.footprintCount.toLocaleString()} mod</span>
                    {lib.modelCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{lib.modelCount.toLocaleString()} 3D</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Library detail inspector */}
          {selectedLib && (
            <div className="lg:col-span-8 rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e2e6f2] dark:border-[#232e46]">
                <div className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-[#5c76e0] dark:text-[#8ea5ff]" />
                  <span className="font-display font-semibold text-sm">{selectedLib.name}</span>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#eff2f9] dark:bg-[#1a2337]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('symbols')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'symbols'
                        ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                        : 'text-[#535c75] dark:text-[#a7b3cf]'
                    }`}
                  >
                    Symbols ({selectedLib.symbols.length.toLocaleString()})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('footprints')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'footprints'
                        ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                        : 'text-[#535c75] dark:text-[#a7b3cf]'
                    }`}
                  >
                    Footprints ({selectedLib.footprints.length.toLocaleString()})
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto flex-1">
                {activeTab === 'symbols' ? (
                  selectedLib.symbols.length === 0 ? (
                    <div className="text-xs text-[#7b849e] py-8 text-center">
                      No .kicad_sym symbols found in this upload.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#e2e6f2] dark:divide-[#232e46]">
                      {selectedLib.symbols.slice(0, 250).map((sym) => (
                        <div key={sym.id} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Cpu className="w-3.5 h-3.5 text-[#379c7d] dark:text-[#74d9b8] shrink-0" />
                              <span className="font-mono text-xs font-medium truncate">
                                {sym.name}
                              </span>
                            </div>
                            <div className="text-xs text-[#7b849e] dark:text-[#7684a3] mt-0.5 truncate">
                              Ref: {sym.referencePrefix} · Footprint:{' '}
                              {sym.footprint || 'Unassigned'}
                            </div>
                          </div>
                          <div className="text-xs font-mono text-[#535c75] dark:text-[#a7b3cf] shrink-0 tabular-nums">
                            {sym.pins.length} pins
                          </div>
                        </div>
                      ))}
                      {selectedLib.symbols.length > 250 && (
                        <div className="py-3 text-xs text-center text-[#7b849e]">
                          Showing first 250 of {selectedLib.symbols.length.toLocaleString()} symbols
                          (all symbols remain indexed for the AI Hardware Agent).
                        </div>
                      )}
                    </div>
                  )
                ) : selectedLib.footprints.length === 0 ? (
                  <div className="text-xs text-[#7b849e] py-8 text-center">
                    No .kicad_mod footprints found in this upload.
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e6f2] dark:divide-[#232e46]">
                    {selectedLib.footprints.slice(0, 250).map((fp) => (
                      <div key={fp.id} className="py-3 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Box className="w-3.5 h-3.5 text-[#d9785f] dark:text-[#f4a48e] shrink-0" />
                            <span className="font-mono text-xs font-medium truncate">
                              {fp.name}
                            </span>
                          </div>
                          <div className="text-xs text-[#7b849e] dark:text-[#7684a3] mt-0.5 truncate">
                            {fp.widthMm} × {fp.heightMm} mm · {fp.packageType} · {fp.layer}
                          </div>
                        </div>
                        <div className="text-xs font-mono text-[#535c75] dark:text-[#a7b3cf] shrink-0 tabular-nums">
                          {fp.pads.length} pads
                        </div>
                      </div>
                    ))}
                    {selectedLib.footprints.length > 250 && (
                      <div className="py-3 text-xs text-center text-[#7b849e]">
                        Showing first 250 of {selectedLib.footprints.length.toLocaleString()}{' '}
                        footprints (all footprints remain indexed for the AI Hardware Agent).
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
