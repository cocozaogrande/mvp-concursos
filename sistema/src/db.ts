import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function openDb(): Promise<Db> {
  let db: Db;
  if (config.databaseUrl) {
    const pg = await import('pg');
    const pool = new pg.default.Pool({ connectionString: config.databaseUrl, ssl: { rejectUnauthorized: false } });
    db = {
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      exec: async (sql) => { await pool.query(sql); },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = config.pgliteDir;
    if (dir !== 'memory://') fs.mkdirSync(path.dirname(dir), { recursive: true });
    const pgl = new PGlite(dir === 'memory://' ? undefined : dir);
    await pgl.waitReady;
    db = {
      query: async (sql, params) => (await pgl.query(sql, params as any[])).rows as any[],
      exec: async (sql) => { await pgl.exec(sql); },
      close: () => pgl.close(),
    };
  }
  await migrate(db);
  return db;
}

async function migrate(db: Db) {
  await db.exec(`CREATE TABLE IF NOT EXISTS _migrations (nome text PRIMARY KEY, aplicada_em timestamptz DEFAULT now())`);
  const dir = path.join(ROOT, 'db', 'migrations');
  const feitas = new Set((await db.query<{ nome: string }>('SELECT nome FROM _migrations')).map((r) => r.nome));
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (feitas.has(f)) continue;
    await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    await db.query('INSERT INTO _migrations(nome) VALUES ($1)', [f]);
  }
}
