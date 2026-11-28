import { and, desc, eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, getPool, isPostgresConfigured } from './index.ts';
import { kicadLibraries, pcbProjects, projectRevisions, users } from './schema.ts';
import type { KiCadLibraryRecord, PcbProject, PublicUser } from '../types/pcb.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

interface LocalStoreData {
  users: StoredUser[];
  libraries: KiCadLibraryRecord[];
  projects: PcbProject[];
}

const DATA_DIR = path.resolve(process.cwd(), '.local_data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

let schemaEnsured = false;

async function ensurePgTables(): Promise<void> {
  if (schemaEnsured) return;
  const pool = getPool();
  if (!pool) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS kicad_libraries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      source_file_name TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      symbol_count INTEGER NOT NULL DEFAULT 0,
      footprint_count INTEGER NOT NULL DEFAULT 0,
      model_count INTEGER NOT NULL DEFAULT 0,
      symbols JSONB NOT NULL,
      footprints JSONB NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS pcb_projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      prompt TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'schematic',
      edge_cuts JSONB NOT NULL,
      autoroute_config JSONB NOT NULL,
      sheets JSONB NOT NULL,
      schematic_components JSONB NOT NULL,
      schematic_wires JSONB NOT NULL,
      schematic_labels JSONB NOT NULL,
      footprints JSONB NOT NULL,
      traces JSONB NOT NULL,
      vias JSONB NOT NULL,
      zones JSONB NOT NULL,
      drc_violations JSONB NOT NULL,
      metrics JSONB NOT NULL,
      spice JSONB NOT NULL,
      ibis JSONB NOT NULL,
      sta JSONB NOT NULL,
      commits JSONB NOT NULL,
      storage_keys JSONB,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS project_revisions (
      id SERIAL PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES pcb_projects(id) ON DELETE CASCADE,
      commit_hash TEXT NOT NULL,
      stage TEXT NOT NULL,
      message TEXT NOT NULL,
      snapshot_key TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  schemaEnsured = true;
}

function readLocalStore(): LocalStoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DATA_FILE)) {
      const initial: LocalStoreData = { users: [], libraries: [], projects: [] };
      fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as LocalStoreData;
    return {
      users: parsed.users || [],
      libraries: parsed.libraries || [],
      projects: parsed.projects || [],
    };
  } catch (err) {
    console.error('Failed reading local store:', err);
    return { users: [], libraries: [], projects: [] };
  }
}

function writeLocalStore(data: LocalStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function mapPgProject(row: typeof pcbProjects.$inferSelect): PcbProject {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description,
    prompt: row.prompt,
    stage: row.stage as PcbProject['stage'],
    edgeCuts: row.edgeCuts,
    autorouteConfig: row.autorouteConfig,
    sheets: row.sheets,
    schematicComponents: row.schematicComponents,
    schematicWires: row.schematicWires,
    schematicLabels: row.schematicLabels,
    footprints: row.footprints,
    traces: row.traces,
    vias: row.vias,
    zones: row.zones,
    drcViolations: row.drcViolations,
    metrics: row.metrics,
    spice: row.spice,
    ibis: row.ibis,
    sta: row.sta,
    commits: row.commits,
    storageKeys: row.storageKeys || undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findUserByEmail(email: string): Promise<StoredUser | null> {
  const normalized = email.trim().toLowerCase();
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
      if (rows.length === 0) return null;
      const u = rows[0];
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        passwordHash: u.passwordHash,
        createdAt: u.createdAt.toISOString(),
      };
    } catch (err) {
      console.error('PostgreSQL findUserByEmail failed:', err);
      throw new Error('Database lookup failed', { cause: err });
    }
  }
  const store = readLocalStore();
  return store.users.find((u) => u.email.toLowerCase() === normalized) || null;
}

export async function findUserById(id: string): Promise<StoredUser | null> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (rows.length === 0) return null;
      const u = rows[0];
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        passwordHash: u.passwordHash,
        createdAt: u.createdAt.toISOString(),
      };
    } catch (err) {
      console.error('PostgreSQL findUserById failed:', err);
      throw new Error('Database lookup failed', { cause: err });
    }
  }
  const store = readLocalStore();
  return store.users.find((u) => u.id === id) || null;
}

export async function createUser(input: StoredUser): Promise<PublicUser> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const inserted = await db
        .insert(users)
        .values({
          id: input.id,
          email: normalizedEmail,
          name: input.name,
          passwordHash: input.passwordHash,
        })
        .returning();
      const u = inserted[0];
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        createdAt: u.createdAt.toISOString(),
      };
    } catch (err) {
      console.error('PostgreSQL createUser failed:', err);
      throw new Error('Unable to register user account', { cause: err });
    }
  }
  const store = readLocalStore();
  const user: StoredUser = { ...input, email: normalizedEmail };
  store.users.push(user);
  writeLocalStore(store);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
  };
}

export async function listLibrariesByUser(userId: string): Promise<KiCadLibraryRecord[]> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db
        .select()
        .from(kicadLibraries)
        .where(eq(kicadLibraries.userId, userId))
        .orderBy(desc(kicadLibraries.createdAt));
      return rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        name: r.name,
        sourceFileName: r.sourceFileName,
        storageKey: r.storageKey,
        symbolCount: r.symbolCount,
        footprintCount: r.footprintCount,
        modelCount: r.modelCount,
        symbols: r.symbols,
        footprints: r.footprints,
        createdAt: r.createdAt.toISOString(),
      }));
    } catch (err) {
      console.error('PostgreSQL listLibrariesByUser failed:', err);
      throw new Error('Failed to load KiCad libraries', { cause: err });
    }
  }
  const store = readLocalStore();
  return store.libraries
    .filter((l) => l.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createLibraryRecord(lib: KiCadLibraryRecord): Promise<KiCadLibraryRecord> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const inserted = await db
        .insert(kicadLibraries)
        .values({
          id: lib.id,
          userId: lib.userId,
          name: lib.name,
          sourceFileName: lib.sourceFileName,
          storageKey: lib.storageKey,
          symbolCount: lib.symbolCount,
          footprintCount: lib.footprintCount,
          modelCount: lib.modelCount,
          symbols: lib.symbols,
          footprints: lib.footprints,
        })
        .returning();
      const r = inserted[0];
      return {
        ...lib,
        createdAt: r.createdAt.toISOString(),
      };
    } catch (err) {
      console.error('PostgreSQL createLibraryRecord failed:', err);
      throw new Error('Failed to save KiCad library', { cause: err });
    }
  }
  const store = readLocalStore();
  store.libraries.push(lib);
  writeLocalStore(store);
  return lib;
}

export async function deleteLibraryRecord(userId: string, libraryId: string): Promise<KiCadLibraryRecord | null> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db
        .delete(kicadLibraries)
        .where(and(eq(kicadLibraries.id, libraryId), eq(kicadLibraries.userId, userId)))
        .returning();
      if (rows.length === 0) return null;
      const r = rows[0];
      return {
        id: r.id,
        userId: r.userId,
        name: r.name,
        sourceFileName: r.sourceFileName,
        storageKey: r.storageKey,
        symbolCount: r.symbolCount,
        footprintCount: r.footprintCount,
        modelCount: r.modelCount,
        symbols: r.symbols,
        footprints: r.footprints,
        createdAt: r.createdAt.toISOString(),
      };
    } catch (err) {
      console.error('PostgreSQL deleteLibraryRecord failed:', err);
      throw new Error('Failed to remove KiCad library', { cause: err });
    }
  }
  const store = readLocalStore();
  const idx = store.libraries.findIndex((l) => l.id === libraryId && l.userId === userId);
  if (idx === -1) return null;
  const [removed] = store.libraries.splice(idx, 1);
  writeLocalStore(store);
  return removed;
}

export async function listProjectsByUser(userId: string): Promise<PcbProject[]> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db
        .select()
        .from(pcbProjects)
        .where(eq(pcbProjects.userId, userId))
        .orderBy(desc(pcbProjects.updatedAt));
      return rows.map(mapPgProject);
    } catch (err) {
      console.error('PostgreSQL listProjectsByUser failed:', err);
      throw new Error('Failed to load PCB projects', { cause: err });
    }
  }
  const store = readLocalStore();
  return store.projects
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProjectById(userId: string, projectId: string): Promise<PcbProject | null> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db
        .select()
        .from(pcbProjects)
        .where(and(eq(pcbProjects.id, projectId), eq(pcbProjects.userId, userId)))
        .limit(1);
      return rows.length ? mapPgProject(rows[0]) : null;
    } catch (err) {
      console.error('PostgreSQL getProjectById failed:', err);
      throw new Error('Failed to load PCB project', { cause: err });
    }
  }
  const store = readLocalStore();
  return store.projects.find((p) => p.id === projectId && p.userId === userId) || null;
}

export async function saveProject(project: PcbProject): Promise<PcbProject> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const now = new Date();
      const rows = await db
        .insert(pcbProjects)
        .values({
          id: project.id,
          userId: project.userId,
          name: project.name,
          description: project.description,
          prompt: project.prompt,
          stage: project.stage,
          edgeCuts: project.edgeCuts,
          autorouteConfig: project.autorouteConfig,
          sheets: project.sheets,
          schematicComponents: project.schematicComponents,
          schematicWires: project.schematicWires,
          schematicLabels: project.schematicLabels,
          footprints: project.footprints,
          traces: project.traces,
          vias: project.vias,
          zones: project.zones,
          drcViolations: project.drcViolations,
          metrics: project.metrics,
          spice: project.spice,
          ibis: project.ibis,
          sta: project.sta,
          commits: project.commits,
          storageKeys: project.storageKeys,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: pcbProjects.id,
          set: {
            name: project.name,
            description: project.description,
            prompt: project.prompt,
            stage: project.stage,
            edgeCuts: project.edgeCuts,
            autorouteConfig: project.autorouteConfig,
            sheets: project.sheets,
            schematicComponents: project.schematicComponents,
            schematicWires: project.schematicWires,
            schematicLabels: project.schematicLabels,
            footprints: project.footprints,
            traces: project.traces,
            vias: project.vias,
            zones: project.zones,
            drcViolations: project.drcViolations,
            metrics: project.metrics,
            spice: project.spice,
            ibis: project.ibis,
            sta: project.sta,
            commits: project.commits,
            storageKeys: project.storageKeys,
            updatedAt: now,
          },
        })
        .returning();

      const latestCommit = project.commits[project.commits.length - 1];
      if (latestCommit) {
        await db.insert(projectRevisions).values({
          projectId: project.id,
          commitHash: latestCommit.hash,
          stage: latestCommit.stage,
          message: latestCommit.message,
          snapshotKey: project.storageKeys?.kicadPcb || null,
        });
      }

      return mapPgProject(rows[0]);
    } catch (err) {
      console.error('PostgreSQL saveProject failed:', err);
      throw new Error('Failed to save PCB project', { cause: err });
    }
  }
  const store = readLocalStore();
  const idx = store.projects.findIndex((p) => p.id === project.id && p.userId === project.userId);
  const updated = { ...project, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    store.projects[idx] = updated;
  } else {
    store.projects.push(updated);
  }
  writeLocalStore(store);
  return updated;
}

export async function deleteProject(userId: string, projectId: string): Promise<boolean> {
  if (isPostgresConfigured()) {
    try {
      await ensurePgTables();
      const db = getDb()!;
      const rows = await db
        .delete(pcbProjects)
        .where(and(eq(pcbProjects.id, projectId), eq(pcbProjects.userId, userId)))
        .returning({ id: pcbProjects.id });
      return rows.length > 0;
    } catch (err) {
      console.error('PostgreSQL deleteProject failed:', err);
      throw new Error('Failed to delete PCB project', { cause: err });
    }
  }
  const store = readLocalStore();
  const prevLen = store.projects.length;
  store.projects = store.projects.filter((p) => !(p.id === projectId && p.userId === userId));
  writeLocalStore(store);
  return store.projects.length < prevLen;
}
