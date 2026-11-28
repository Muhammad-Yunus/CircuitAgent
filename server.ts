import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  createLibraryRecord,
  createUser,
  deleteLibraryRecord,
  deleteProject,
  findUserByEmail,
  getProjectById,
  listLibrariesByUser,
  listProjectsByUser,
  saveProject,
} from './src/db/store.ts';
import { generatePcbProjectFromPrompt } from './src/server/aiAgent.ts';
import {
  type AuthenticatedRequest,
  hashPassword,
  requireAuth,
  signAuthToken,
  verifyPassword,
} from './src/server/auth.ts';
import { computeAnalyses, runAutorouterEngine } from './src/server/autorouter.ts';
import {
  generateKiCadPcbSexpr,
  generateKiCadSchematicSexpr,
  generateSpecctraDsn,
  parseUploadedArchiveOrFile,
  parseUploadedFileFromDisk,
} from './src/server/kicadParser.ts';
import {
  deleteObject,
  getSafeTempUploadPath,
  putFileStream,
  putObject,
} from './src/server/storage.ts';
import type {
  AutorouteConfig,
  BoardEdgeCuts,
  KiCadLibraryRecord,
  PcbFootprintInstance,
  PcbProject,
} from './src/types/pcb.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per file for legacy endpoint
    files: 12,
  },
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 16 * 1024 * 1024, // 16 MB max per chunk (8 MB default)
    files: 1,
  },
});

const DEFAULT_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks (proxy-safe)

interface UploadJob {
  id: string;
  userId: string;
  fileName: string;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  receivedChunkIndices: Set<number>;
  receivedChunks: number;
  receivedBytes: number;
  tempFilePath: string;
  status: 'uploading' | 'parsing' | 'storing' | 'indexing' | 'completed' | 'error' | 'cancelled';
  scannedEntries: number;
  totalEntries: number;
  symbolCount: number;
  footprintCount: number;
  modelCount: number;
  storePercent: number;
  error?: string;
  library?: KiCadLibraryRecord;
  createdAt: number;
}

const uploadJobs = new Map<string, UploadJob>();

function cleanupTempFile(filePath: string) {
  fs.promises.unlink(filePath).catch(() => {});
}

function isJobCancelled(job: UploadJob): boolean {
  return job.status === 'cancelled';
}

async function processUploadJob(job: UploadJob): Promise<void> {
  try {
    if (isJobCancelled(job)) return;

    job.status = 'parsing';
    const parsed = await parseUploadedFileFromDisk(
      job.tempFilePath,
      job.fileName,
      (progress) => {
        job.scannedEntries = progress.scannedEntries;
        job.totalEntries = progress.totalEntries;
        job.symbolCount = progress.symbolCount;
        job.footprintCount = progress.footprintCount;
        job.modelCount = progress.modelCount;
      }
    );

    if (isJobCancelled(job)) return;

    job.status = 'storing';
    const libId = crypto.randomUUID();
    const safeFile = job.fileName.replace(/[^a-zA-Z0-9_.\-]/g, '_');
    const storageRes = await putFileStream(
      `libraries/${job.userId}/${libId}/${safeFile}`,
      job.tempFilePath,
      job.fileName.toLowerCase().endsWith('.zip') ? 'application/zip' : 'application/octet-stream',
      (loaded, total) => {
        if (total > 0) {
          job.storePercent = Math.min(100, Math.round((loaded / total) * 100));
        }
      }
    );

    if (isJobCancelled(job)) return;

    job.status = 'indexing';
    job.storePercent = 100;

    const record: KiCadLibraryRecord = {
      id: libId,
      userId: job.userId,
      name: parsed.libraryName,
      sourceFileName: job.fileName,
      storageKey: storageRes.key,
      symbolCount: parsed.symbols.length,
      footprintCount: parsed.footprints.length,
      modelCount: parsed.modelCount,
      symbols: parsed.symbols,
      footprints: parsed.footprints,
      createdAt: new Date().toISOString(),
    };

    const saved = await createLibraryRecord(record);
    job.library = saved;
    job.status = 'completed';
  } catch (err: unknown) {
    console.error('Background library processing error:', err);
    if (job.status !== 'cancelled') {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Failed to parse KiCad archive.';
    }
  } finally {
    cleanupTempFile(job.tempFilePath);
    setTimeout(() => uploadJobs.delete(job.id), 15 * 60 * 1000);
  }
}

async function persistProjectArtifacts(project: PcbProject): Promise<PcbProject> {
  const schSexpr = generateKiCadSchematicSexpr(project);
  const pcbSexpr = generateKiCadPcbSexpr(project);
  const dsnSexpr = generateSpecctraDsn(project);

  const prefix = `projects/${project.userId}/${project.id}`;
  const [schRes, pcbRes, dsnRes] = await Promise.all([
    putObject(`${prefix}/${project.id}.kicad_sch`, schSexpr, 'application/octet-stream'),
    putObject(`${prefix}/${project.id}.kicad_pcb`, pcbSexpr, 'application/octet-stream'),
    putObject(`${prefix}/${project.id}.dsn`, dsnSexpr, 'application/octet-stream'),
  ]);

  project.storageKeys = {
    kicadSch: schRes.key,
    kicadPcb: pcbRes.key,
    specctraDsn: dsnRes.key,
  };
  return project;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Authentication Routes
  app.post('/api/auth/register', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please provide your display name (at least 2 characters).' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const existing = await findUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const user = await createUser({
        id: crypto.randomUUID(),
        email,
        name,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      });

      const token = signAuthToken(user);
      res.status(201).json({ user, token });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Failed to create account.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const existing = await findUserByEmail(email);
      if (!existing || !verifyPassword(password, existing.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const publicUser = {
        id: existing.id,
        email: existing.email,
        name: existing.name,
        createdAt: existing.createdAt,
      };
      const token = signAuthToken(publicUser);
      res.json({ user: publicUser, token });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Failed to sign in.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // KiCad Library Routes (Single .kicad_sym, .kicad_mod, or Bulk .zip)
  app.get('/api/libraries', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const libs = await listLibrariesByUser(req.user!.id);
      res.json({ libraries: libs });
    } catch (err) {
      console.error('List libraries error:', err);
      res.status(500).json({ error: 'Failed to load KiCad libraries.' });
    }
  });

  app.post(
    '/api/libraries/upload',
    requireAuth,
    upload.array('files', 12),
    async (req: AuthenticatedRequest, res) => {
      try {
        const files = req.files as Express.Multer.File[] | undefined;
        if (!files || files.length === 0) {
          res.status(400).json({ error: 'Select one or more .zip, .kicad_sym, or .kicad_mod files.' });
          return;
        }

        const createdLibs: KiCadLibraryRecord[] = [];
        for (const file of files) {
          const parsed = await parseUploadedArchiveOrFile(file.originalname, file.buffer);
          const libId = crypto.randomUUID();
          const safeFile = file.originalname.replace(/[^a-zA-Z0-9_.\-]/g, '_');
          const storageRes = await putObject(
            `libraries/${req.user!.id}/${libId}/${safeFile}`,
            file.buffer,
            file.mimetype || 'application/octet-stream'
          );

          const record: KiCadLibraryRecord = {
            id: libId,
            userId: req.user!.id,
            name: parsed.libraryName,
            sourceFileName: file.originalname,
            storageKey: storageRes.key,
            symbolCount: parsed.symbols.length,
            footprintCount: parsed.footprints.length,
            modelCount: parsed.modelCount,
            symbols: parsed.symbols,
            footprints: parsed.footprints,
            createdAt: new Date().toISOString(),
          };

          const saved = await createLibraryRecord(record);
          createdLibs.push(saved);
        }

        res.status(201).json({ libraries: createdLibs });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to parse KiCad library upload.';
        console.error('Upload library error:', err);
        res.status(400).json({ error: msg });
      }
    }
  );

  // Chunked Resumable Upload Routes (2 MB proxy-safe chunks with idempotent offset writes)
  app.post('/api/libraries/upload/init', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
      const fileSize = Number(req.body?.fileSize || 0);
      const requestedChunkSize = Number(req.body?.chunkSize || DEFAULT_CHUNK_SIZE);
      const chunkSize = Math.min(
        8 * 1024 * 1024,
        Math.max(256 * 1024, Number.isFinite(requestedChunkSize) ? requestedChunkSize : DEFAULT_CHUNK_SIZE)
      );
      const totalChunks = Math.max(1, Math.ceil(fileSize / chunkSize));

      if (!fileName || !/\.(zip|kicad_sym|kicad_mod)$/i.test(fileName)) {
        res.status(400).json({ error: 'Only .zip, .kicad_sym, or .kicad_mod files are supported.' });
        return;
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 2.5 * 1024 * 1024 * 1024) {
        res.status(400).json({ error: 'File size must be between 1 byte and 2.5 GB.' });
        return;
      }

      const jobId = crypto.randomUUID();
      const tempFilePath = getSafeTempUploadPath(jobId);
      fs.writeFileSync(tempFilePath, Buffer.alloc(0));

      const job: UploadJob = {
        id: jobId,
        userId: req.user!.id,
        fileName,
        fileSize,
        chunkSize,
        totalChunks,
        receivedChunkIndices: new Set<number>(),
        receivedChunks: 0,
        receivedBytes: 0,
        tempFilePath,
        status: 'uploading',
        scannedEntries: 0,
        totalEntries: 0,
        symbolCount: 0,
        footprintCount: 0,
        modelCount: 0,
        storePercent: 0,
        createdAt: Date.now(),
      };
      uploadJobs.set(jobId, job);

      res.status(201).json({ jobId, chunkSize, totalChunks });
    } catch (err) {
      console.error('Upload init error:', err);
      res.status(500).json({ error: 'Failed to initialize upload.' });
    }
  });

  app.post(
    '/api/libraries/upload/chunk',
    requireAuth,
    chunkUpload.single('chunk'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId : '';
        const chunkIndex = Number(req.body?.chunkIndex);
        const job = uploadJobs.get(jobId);
        if (!job || job.userId !== req.user!.id) {
          res.status(404).json({ error: 'Upload session not found.' });
          return;
        }
        if (job.status === 'cancelled') {
          res.status(409).json({ error: 'Upload was cancelled.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'Missing chunk payload.' });
          return;
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= job.totalChunks) {
          res.status(400).json({ error: 'Invalid chunk index.' });
          return;
        }

        const writeOffset = chunkIndex * job.chunkSize;
        const fh = await fs.promises.open(job.tempFilePath, 'r+');
        try {
          await fh.write(req.file.buffer, 0, req.file.buffer.length, writeOffset);
        } finally {
          await fh.close();
        }

        if (!job.receivedChunkIndices.has(chunkIndex)) {
          job.receivedChunkIndices.add(chunkIndex);
          job.receivedChunks = job.receivedChunkIndices.size;
          job.receivedBytes += req.file.buffer.length;
        }

        res.json({
          receivedChunks: job.receivedChunks,
          receivedBytes: job.receivedBytes,
          totalChunks: job.totalChunks,
        });
      } catch (err) {
        console.error('Chunk upload error:', err);
        res.status(500).json({ error: 'Failed to write upload chunk.' });
      }
    }
  );

  app.post('/api/libraries/upload/complete', requireAuth, (req: AuthenticatedRequest, res) => {
    const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId : '';
    const job = uploadJobs.get(jobId);
    if (!job || job.userId !== req.user!.id) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    if (job.receivedChunkIndices.size < job.totalChunks) {
      res.status(400).json({
        error: `Upload incomplete (${job.receivedChunkIndices.size}/${job.totalChunks} chunks received).`,
      });
      return;
    }
    if (job.status === 'uploading') {
      void processUploadJob(job);
    }
    res.status(202).json({ jobId: job.id });
  });

  app.get('/api/libraries/upload/status/:jobId', requireAuth, (req: AuthenticatedRequest, res) => {
    const job = uploadJobs.get(String(req.params.jobId));
    if (!job || job.userId !== req.user!.id) {
      res.status(404).json({ error: 'Upload job not found.' });
      return;
    }
    res.json({
      jobId: job.id,
      fileName: job.fileName,
      fileSize: job.fileSize,
      status: job.status,
      receivedBytes: job.receivedBytes,
      receivedChunks: job.receivedChunks,
      totalChunks: job.totalChunks,
      scannedEntries: job.scannedEntries,
      totalEntries: job.totalEntries,
      symbolCount: job.symbolCount,
      footprintCount: job.footprintCount,
      modelCount: job.modelCount,
      storePercent: job.storePercent,
      error: job.error,
      library: job.library,
    });
  });

  app.delete('/api/libraries/upload/:jobId', requireAuth, (req: AuthenticatedRequest, res) => {
    const job = uploadJobs.get(String(req.params.jobId));
    if (!job || job.userId !== req.user!.id) {
      res.status(404).json({ error: 'Upload job not found.' });
      return;
    }
    job.status = 'cancelled';
    cleanupTempFile(job.tempFilePath);
    uploadJobs.delete(job.id);
    res.json({ ok: true });
  });

  app.delete('/api/libraries/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const removed = await deleteLibraryRecord(req.user!.id, String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Library not found.' });
        return;
      }
      if (removed.storageKey) {
        await deleteObject(removed.storageKey);
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete library error:', err);
      res.status(500).json({ error: 'Failed to delete KiCad library.' });
    }
  });

  // PCB Project Routes
  app.get('/api/projects', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const projects = await listProjectsByUser(req.user!.id);
      res.json({ projects });
    } catch (err) {
      console.error('List projects error:', err);
      res.status(500).json({ error: 'Failed to load PCB projects.' });
    }
  });

  app.post('/api/projects/generate', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const edgeCuts = req.body?.edgeCuts as BoardEdgeCuts | undefined;
      const autorouteConfig = req.body?.autorouteConfig as AutorouteConfig | undefined;
      const existingProjectId =
        typeof req.body?.projectId === 'string' ? req.body.projectId : undefined;

      if (!prompt || prompt.length < 4) {
        res.status(400).json({ error: 'Please describe the PCB circuit you want to generate.' });
        return;
      }
      if (!edgeCuts || edgeCuts.widthMm < 15 || edgeCuts.heightMm < 15) {
        res.status(400).json({ error: 'Valid Edge.Cuts board dimensions (minimum 15x15mm) are required.' });
        return;
      }

      const libraries = await listLibrariesByUser(req.user!.id);
      const { project, aiProvider } = await generatePcbProjectFromPrompt({
        userId: req.user!.id,
        prompt,
        edgeCuts,
        autorouteConfig: autorouteConfig || {
          engine: 'astar-lee',
          trackWidthMm: 0.2,
          clearanceMm: 0.15,
          viaDrillMm: 0.3,
          viaDiameterMm: 0.6,
          diffPairGapMm: 0.15,
          prefer45Deg: true,
          ripUpIterations: 3,
        },
        libraries,
        existingProjectId,
      });

      await persistProjectArtifacts(project);
      const saved = await saveProject(project);
      res.status(201).json({ project: saved, aiProvider });
    } catch (err) {
      console.error('Generate PCB project error:', err);
      res.status(500).json({ error: 'Failed to generate PCB design.' });
    }
  });

  app.post('/api/projects/:id/autoroute', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const existing = await getProjectById(req.user!.id, String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const edgeCuts: BoardEdgeCuts = req.body?.edgeCuts || existing.edgeCuts;
      const autorouteConfig: AutorouteConfig = req.body?.autorouteConfig || existing.autorouteConfig;
      const footprints: PcbFootprintInstance[] = req.body?.footprints || existing.footprints;

      // Re-validate whether each footprint is inside Edge.Cuts
      const checkedFootprints = footprints.map((fp) => ({
        ...fp,
        placed:
          fp.x >= 2 &&
          fp.x <= edgeCuts.widthMm - 2 &&
          fp.y >= 2 &&
          fp.y <= edgeCuts.heightMm - 2,
      }));

      const routed = runAutorouterEngine(checkedFootprints, edgeCuts, autorouteConfig);
      const analyses = computeAnalyses(routed.traces, checkedFootprints, autorouteConfig);

      const updated: PcbProject = {
        ...existing,
        edgeCuts,
        autorouteConfig,
        footprints: checkedFootprints,
        traces: routed.traces,
        vias: routed.vias,
        zones: routed.zones,
        drcViolations: routed.drcViolations,
        spice: analyses.spice,
        ibis: analyses.ibis,
        sta: analyses.sta,
        metrics: {
          ...existing.metrics,
          footprintCount: checkedFootprints.filter((f) => f.placed).length,
          viaCount: routed.vias.length,
          trackLengthMeters: routed.totalTrackLengthMeters,
          drcErrors: routed.drcViolations.filter((v) => v.severity === 'error').length,
          drcWarnings: routed.drcViolations.filter((v) => v.severity === 'warning').length,
        },
        commits: [
          ...existing.commits,
          {
            hash: crypto.randomBytes(4).toString('hex').slice(0, 7),
            stage: 'routing',
            message: `Re-routed ${routed.traces.length} segments (${routed.vias.length} vias) using ${autorouteConfig.engine}`,
            timestamp: new Date().toISOString(),
          },
        ],
        updatedAt: new Date().toISOString(),
      };

      await persistProjectArtifacts(updated);
      const saved = await saveProject(updated);
      res.json({ project: saved });
    } catch (err) {
      console.error('Autoroute error:', err);
      res.status(500).json({ error: 'Autorouting failed.' });
    }
  });

  app.put('/api/projects/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const existing = await getProjectById(req.user!.id, String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const updated: PcbProject = {
        ...existing,
        name: typeof req.body?.name === 'string' ? req.body.name : existing.name,
        stage: req.body?.stage || existing.stage,
        edgeCuts: req.body?.edgeCuts || existing.edgeCuts,
        autorouteConfig: req.body?.autorouteConfig || existing.autorouteConfig,
        footprints: req.body?.footprints || existing.footprints,
        updatedAt: new Date().toISOString(),
      };

      const saved = await saveProject(updated);
      res.json({ project: saved });
    } catch (err) {
      console.error('Update project error:', err);
      res.status(500).json({ error: 'Failed to update project.' });
    }
  });

  app.delete('/api/projects/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ok = await deleteProject(req.user!.id, String(req.params.id));
      if (!ok) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete project error:', err);
      res.status(500).json({ error: 'Failed to delete project.' });
    }
  });

  app.get('/api/projects/:id/export', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const project = await getProjectById(req.user!.id, String(req.params.id));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const zip = new JSZip();
      const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'board';

      zip.file(`${slug}.kicad_sch`, generateKiCadSchematicSexpr(project));
      zip.file(`${slug}.kicad_pcb`, generateKiCadPcbSexpr(project));
      zip.file(`${slug}.dsn`, generateSpecctraDsn(project));

      const bomRows = [
        'Reference,Value,Footprint,X_mm,Y_mm,Rotation_deg,Layer',
        ...project.footprints.map(
          (f) => `"${f.ref}","${f.value}","${f.footprintName}",${f.x},${f.y},${f.rotation},"${f.layer}"`
        ),
      ];
      zip.file(`${slug}-bom.csv`, bomRows.join('\n'));
      zip.file(`${slug}-drc-report.json`, JSON.stringify({
        board: project.edgeCuts,
        autorouter: project.autorouteConfig,
        metrics: project.metrics,
        violations: project.drcViolations,
        analyses: {
          spice: project.spice,
          ibis: project.ibis,
          sta: project.sta,
        },
      }, null, 2));

      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-kicad-bundle.zip"`);
      res.send(buffer);
    } catch (err) {
      console.error('Export KiCad zip error:', err);
      res.status(500).json({ error: 'Failed to export KiCad package.' });
    }
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Ensure local storage dir exists cleanly on disk when needed
  const dataDir = path.resolve(process.cwd(), '.local_data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  // Clean up any leftover temp upload files from interrupted runs
  const tmpUploadDir = path.resolve(process.cwd(), '.local_storage', 'tmp_uploads');
  if (fs.existsSync(tmpUploadDir)) {
    for (const entry of fs.readdirSync(tmpUploadDir)) {
      if (entry.endsWith('.part')) {
        fs.promises.unlink(path.join(tmpUploadDir, entry)).catch(() => {});
      }
    }
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`CircuitAgent listening on http://0.0.0.0:${port}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
