// Ponto de entrada serverless (Vercel) do mesmo painel servido localmente por `npm run serve`.
// Reaproveita o listener puro de src/server.ts; a conexão com o banco é reaberta a cada cold start
// e reaproveitada enquanto a função ficar "quente".
import type { IncomingMessage, ServerResponse } from 'node:http';
import { openDb, type Db } from '../src/db.js';
import { criarListener } from '../src/server.js';

let dbPromise: Promise<Db> | null = null;
function getDb() {
  if (!dbPromise) dbPromise = openDb().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const db = await getDb();
  return criarListener(db)(req, res);
}
