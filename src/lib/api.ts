import type {
  AutorouteConfig,
  BoardEdgeCuts,
  KiCadLibraryRecord,
  PcbFootprintInstance,
  PcbProject,
  PublicUser,
} from '../types/pcb.ts';

let memoryAuthToken: string | null = null;
let unauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setUnauthorizedHandler(handler: ((message: string) => void) | null): void {
  unauthorizedHandler = handler;
}

function handleUnauthorizedResponse(message: string, hadToken: boolean) {
  if (hadToken) {
    memoryAuthToken = null;
    unauthorizedHandler?.(message || 'Your session expired. Please sign in again.');
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  retryTransient = true
): Promise<T> {
  const maxAttempts = retryTransient ? 3 : 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers = new Headers(options.headers);
    const hadToken = Boolean(memoryAuthToken);
    if (memoryAuthToken) {
      headers.set('Authorization', `Bearer ${memoryAuthToken}`);
    }
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    try {
      const resp = await fetch(url, { ...options, headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const errMsg = (data as { error?: string }).error || `Request failed (${resp.status})`;
        if (resp.status === 401) {
          handleUnauthorizedResponse(errMsg, hadToken);
          throw new Error(errMsg);
        }
        if (retryTransient && (resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt * 600));
          continue;
        }
        throw new Error(errMsg);
      }
      return data as T;
    } catch (err) {
      lastError = err;
      const isNetworkFailure =
        err instanceof TypeError ||
        (err instanceof Error && /failed to fetch|networkerror|network error/i.test(err.message));
      if (retryTransient && isNetworkFailure && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 600));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

export async function registerAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(res.token);
  return res;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(res.token);
  return res;
}

export async function fetchProjects(): Promise<PcbProject[]> {
  const res = await apiRequest<{ projects: PcbProject[] }>('/api/projects');
  return res.projects;
}

export async function generateProject(payload: {
  prompt: string;
  edgeCuts: BoardEdgeCuts;
  autorouteConfig: AutorouteConfig;
  projectId?: string;
}): Promise<{ project: PcbProject; aiProvider: string }> {
  return apiRequest<{ project: PcbProject; aiProvider: string }>(
    '/api/projects/generate',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    false
  );
}

export async function autorouteProject(
  projectId: string,
  payload: {
    edgeCuts?: BoardEdgeCuts;
    autorouteConfig?: AutorouteConfig;
    footprints?: PcbFootprintInstance[];
  }
): Promise<{ project: PcbProject }> {
  return apiRequest<{ project: PcbProject }>(
    `/api/projects/${projectId}/autoroute`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    false
  );
}

export async function updateProject(
  projectId: string,
  payload: Partial<Pick<PcbProject, 'name' | 'stage' | 'edgeCuts' | 'autorouteConfig' | 'footprints'>>
): Promise<{ project: PcbProject }> {
  return apiRequest<{ project: PcbProject }>(`/api/projects/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function removeProject(projectId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/projects/${projectId}`, {
    method: 'DELETE',
  });
}

export async function downloadProjectBundle(projectId: string, projectName: string): Promise<void> {
  const headers = new Headers();
  const hadToken = Boolean(memoryAuthToken);
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const resp = await fetch(`/api/projects/${projectId}/export`, { headers });
  if (!resp.ok) {
    if (resp.status === 401) {
      handleUnauthorizedResponse('Your session expired. Please sign in again.', hadToken);
    }
    throw new Error('Failed to export KiCad project archive');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'kicad-board';
  a.download = `${slug}-kicad-bundle.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchLibraries(): Promise<KiCadLibraryRecord[]> {
  const res = await apiRequest<{ libraries: KiCadLibraryRecord[] }>('/api/libraries');
  return res.libraries;
}

export interface UploadProgressState {
  phase: 'uploading' | 'parsing' | 'storing' | 'indexing' | 'completed';
  fileName: string;
  loadedBytes: number;
  totalBytes: number;
  uploadPercent: number;
  speedMbps: number;
  etaSeconds: number | null;
  scannedEntries: number;
  totalEntries: number;
  symbolCount: number;
  footprintCount: number;
  modelCount: number;
  storePercent: number;
  overallPercent: number;
}

interface ServerUploadStatus {
  jobId: string;
  fileName: string;
  fileSize: number;
  status: 'uploading' | 'parsing' | 'storing' | 'indexing' | 'completed' | 'error' | 'cancelled';
  receivedBytes: number;
  scannedEntries: number;
  totalEntries: number;
  symbolCount: number;
  footprintCount: number;
  modelCount: number;
  storePercent: number;
  error?: string;
  library?: KiCadLibraryRecord;
}

function sendChunkAttemptWithXhr(
  formData: FormData,
  onChunkProgress: (loadedInChunk: number) => void,
  abortSignal?: AbortSignal
): Promise<{ retryable: boolean; status: number; error: Error }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const hadToken = Boolean(memoryAuthToken);
    xhr.open('POST', '/api/libraries/upload/chunk');
    xhr.timeout = 60_000;
    if (memoryAuthToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryAuthToken}`);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new Error('Upload cancelled'));
    };

    if (abortSignal) {
      if (abortSignal.aborted) {
        reject(new Error('Upload cancelled'));
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onChunkProgress(ev.loaded);
      }
    };

    xhr.onload = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ retryable: false, status: xhr.status, error: new Error('') });
        return;
      }

      let errMsg = `Chunk upload failed (${xhr.status})`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { error?: string };
        if (parsed.error) errMsg = parsed.error;
      } catch {
        // ignore non-JSON body
      }

      if (xhr.status === 401) {
        handleUnauthorizedResponse(errMsg, hadToken);
        reject(new Error(errMsg));
        return;
      }

      const retryable =
        xhr.status === 408 ||
        xhr.status === 429 ||
        xhr.status === 500 ||
        xhr.status === 502 ||
        xhr.status === 503 ||
        xhr.status === 504;
      resolve({ retryable, status: xhr.status, error: new Error(errMsg) });
    };

    xhr.onerror = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      resolve({
        retryable: true,
        status: 0,
        error: new Error('Network error while uploading chunk'),
      });
    };

    xhr.ontimeout = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      resolve({
        retryable: true,
        status: 0,
        error: new Error('Chunk upload timed out'),
      });
    };

    xhr.send(formData);
  });
}

async function sendChunkWithRetry(
  buildFormData: () => FormData,
  onChunkProgress: (loadedInChunk: number) => void,
  abortSignal?: AbortSignal
): Promise<void> {
  const MAX_RETRIES = 4;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const res = await sendChunkAttemptWithXhr(buildFormData(), onChunkProgress, abortSignal);
    if (res.status >= 200 && res.status < 300) {
      return;
    }
    if (!res.retryable || attempt === MAX_RETRIES) {
      throw res.error;
    }
    onChunkProgress(0);
    await new Promise((r) => setTimeout(r, attempt * 800));
  }
}

export async function uploadLibraryWithProgress(
  file: File,
  onProgress: (state: UploadProgressState) => void,
  abortSignal?: AbortSignal
): Promise<KiCadLibraryRecord> {
  const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks (proxy & unstable-network friendly)
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
  const startTime = Date.now();

  const initRes = await apiRequest<{ jobId: string; chunkSize: number }>(
    '/api/libraries/upload/init',
    {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        fileSize: file.size,
        chunkSize: CHUNK_SIZE,
        totalChunks,
      }),
    }
  );

  const jobId = initRes.jobId;
  const effectiveChunkSize = initRes.chunkSize || CHUNK_SIZE;
  const serverTotalChunks = Math.max(1, Math.ceil(file.size / effectiveChunkSize));
  let uploadedBaseBytes = 0;

  try {
    for (let idx = 0; idx < serverTotalChunks; idx++) {
      if (abortSignal?.aborted) {
        throw new Error('Upload cancelled');
      }
      const start = idx * effectiveChunkSize;
      const end = Math.min(file.size, start + effectiveChunkSize);
      const blob = file.slice(start, end);

      const buildForm = () => {
        const form = new FormData();
        form.append('jobId', jobId);
        form.append('chunkIndex', String(idx));
        form.append('chunk', blob, `${file.name}.part${idx}`);
        return form;
      };

      await sendChunkWithRetry(
        buildForm,
        (loadedInChunk) => {
          const totalLoaded = Math.min(file.size, uploadedBaseBytes + loadedInChunk);
          const elapsedSec = Math.max(0.2, (Date.now() - startTime) / 1000);
          const bytesPerSec = totalLoaded / elapsedSec;
          const speedMbps = bytesPerSec / (1024 * 1024);
          const remainingBytes = Math.max(0, file.size - totalLoaded);
          const etaSeconds = bytesPerSec > 0 ? Math.ceil(remainingBytes / bytesPerSec) : null;
          const uploadPercent = Math.min(100, Math.round((totalLoaded / file.size) * 100));

          onProgress({
            phase: 'uploading',
            fileName: file.name,
            loadedBytes: totalLoaded,
            totalBytes: file.size,
            uploadPercent,
            speedMbps: Number(speedMbps.toFixed(1)),
            etaSeconds,
            scannedEntries: 0,
            totalEntries: 0,
            symbolCount: 0,
            footprintCount: 0,
            modelCount: 0,
            storePercent: 0,
            overallPercent: Math.round(uploadPercent * 0.7),
          });
        },
        abortSignal
      );

      uploadedBaseBytes = end;
    }

    await apiRequest<{ jobId: string }>('/api/libraries/upload/complete', {
      method: 'POST',
      body: JSON.stringify({ jobId }),
    });

    // Poll server-side parsing & RustFS storage progress
    while (true) {
      if (abortSignal?.aborted) {
        throw new Error('Upload cancelled');
      }
      const st = await apiRequest<ServerUploadStatus>(`/api/libraries/upload/status/${jobId}`);

      if (st.status === 'error') {
        throw new Error(st.error || 'Archive processing failed');
      }
      if (st.status === 'cancelled') {
        throw new Error('Upload cancelled');
      }

      const parseRatio =
        st.totalEntries > 0 ? Math.min(1, st.scannedEntries / st.totalEntries) : 0;
      let overallPercent = 70;
      if (st.status === 'parsing') {
        overallPercent = 70 + Math.round(parseRatio * 15);
      } else if (st.status === 'storing') {
        overallPercent = 85 + Math.round((st.storePercent / 100) * 12);
      } else if (st.status === 'indexing') {
        overallPercent = 98;
      } else if (st.status === 'completed') {
        overallPercent = 100;
      }

      onProgress({
        phase: st.status === 'uploading' ? 'parsing' : st.status,
        fileName: file.name,
        loadedBytes: file.size,
        totalBytes: file.size,
        uploadPercent: 100,
        speedMbps: 0,
        etaSeconds: null,
        scannedEntries: st.scannedEntries,
        totalEntries: st.totalEntries,
        symbolCount: st.symbolCount,
        footprintCount: st.footprintCount,
        modelCount: st.modelCount,
        storePercent: st.storePercent,
        overallPercent,
      });

      if (st.status === 'completed' && st.library) {
        return st.library;
      }

      await new Promise((r) => setTimeout(r, 400));
    }
  } catch (err) {
    await apiRequest(`/api/libraries/upload/${jobId}`, { method: 'DELETE' }, false).catch(() => {});
    throw err;
  }
}

export async function removeLibrary(libraryId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/libraries/${libraryId}`, {
    method: 'DELETE',
  });
}
