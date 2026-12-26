import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import { isProductionMode } from '../security/config';

if (isProductionMode() && !process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set in production');
}

const connectionString =
  process.env.DATABASE_URL ?? 'postgres://cms_app:cms_app_password@localhost:5432/secure_cms';

export const sqlClient = postgres(connectionString, {
  max: 10,
  idle_timeout: 20,
});

export const db = drizzle(sqlClient, { schema });
export type Database = typeof db;
