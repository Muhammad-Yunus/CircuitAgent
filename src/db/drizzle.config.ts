import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const host = process.env.DB_HOST || 'localhost';
const port = Number(process.env.DB_PORT || '5432');
const database = process.env.DB_NAME || 'circuitagent';
const user = process.env.DB_USER || 'postgres';
const password = process.env.DB_PASSWORD || '';
const ssl = process.env.DB_SSL === 'true';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    host,
    port,
    user,
    password,
    database,
    ssl,
  },
  verbose: true,
});
