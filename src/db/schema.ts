import { relations } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  AutorouteConfig,
  BoardEdgeCuts,
  CommitLogEntry,
  DesignMetrics,
  DrcViolation,
  IbisAnalysis,
  KiCadFootprintItem,
  KiCadSymbolItem,
  PcbFootprintInstance,
  PcbTrace,
  PcbVia,
  PcbZone,
  SchematicComponent,
  SchematicNetLabel,
  SchematicSheet,
  SchematicWire,
  SpiceAnalysis,
  StaAnalysis,
} from '../types/pcb.ts';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const kicadLibraries = pgTable('kicad_libraries', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  sourceFileName: text('source_file_name').notNull(),
  storageKey: text('storage_key').notNull(),
  symbolCount: integer('symbol_count').notNull().default(0),
  footprintCount: integer('footprint_count').notNull().default(0),
  modelCount: integer('model_count').notNull().default(0),
  symbols: jsonb('symbols').$type<KiCadSymbolItem[]>().notNull(),
  footprints: jsonb('footprints').$type<KiCadFootprintItem[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pcbProjects = pgTable('pcb_projects', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  prompt: text('prompt').notNull(),
  stage: text('stage').notNull().default('schematic'),
  edgeCuts: jsonb('edge_cuts').$type<BoardEdgeCuts>().notNull(),
  autorouteConfig: jsonb('autoroute_config').$type<AutorouteConfig>().notNull(),
  sheets: jsonb('sheets').$type<SchematicSheet[]>().notNull(),
  schematicComponents: jsonb('schematic_components').$type<SchematicComponent[]>().notNull(),
  schematicWires: jsonb('schematic_wires').$type<SchematicWire[]>().notNull(),
  schematicLabels: jsonb('schematic_labels').$type<SchematicNetLabel[]>().notNull(),
  footprints: jsonb('footprints').$type<PcbFootprintInstance[]>().notNull(),
  traces: jsonb('traces').$type<PcbTrace[]>().notNull(),
  vias: jsonb('vias').$type<PcbVia[]>().notNull(),
  zones: jsonb('zones').$type<PcbZone[]>().notNull(),
  drcViolations: jsonb('drc_violations').$type<DrcViolation[]>().notNull(),
  metrics: jsonb('metrics').$type<DesignMetrics>().notNull(),
  spice: jsonb('spice').$type<SpiceAnalysis>().notNull(),
  ibis: jsonb('ibis').$type<IbisAnalysis>().notNull(),
  sta: jsonb('sta').$type<StaAnalysis>().notNull(),
  commits: jsonb('commits').$type<CommitLogEntry[]>().notNull(),
  storageKeys: jsonb('storage_keys').$type<{
    kicadSch?: string;
    kicadPcb?: string;
    specctraDsn?: string;
  }>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projectRevisions = pgTable('project_revisions', {
  id: serial('id').primaryKey(),
  projectId: text('project_id')
    .references(() => pcbProjects.id, { onDelete: 'cascade' })
    .notNull(),
  commitHash: text('commit_hash').notNull(),
  stage: text('stage').notNull(),
  message: text('message').notNull(),
  snapshotKey: text('snapshot_key'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  libraries: many(kicadLibraries),
  projects: many(pcbProjects),
}));

export const librariesRelations = relations(kicadLibraries, ({ one }) => ({
  owner: one(users, {
    fields: [kicadLibraries.userId],
    references: [users.id],
  }),
}));

export const projectsRelations = relations(pcbProjects, ({ one, many }) => ({
  owner: one(users, {
    fields: [pcbProjects.userId],
    references: [users.id],
  }),
  revisions: many(projectRevisions),
}));
