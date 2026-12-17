// Ponto de entrada serverless (Vercel) da área do aluno, servida em /estudar no
// mesmo domínio/projeto da landing e do painel. Reaproveita o listener puro de
// sistema/src/aluno.ts; a conexão com o banco é reaberta a cada cold start e
// reaproveitada enquanto a função ficar "quente".
import type { IncomingMessage, ServerResponse } from 'node:http';
import { openDb, type Db } from '../sistema/src/db.js';
import { criarListenerAluno } from '../sistema/src/aluno.js';

let dbPromise: Promise<Db> | null = null;
function getDb() {
  if (!dbPromise) dbPromise = openDb().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const db = await getDb();
  return criarListenerAluno(db)(req, res);
}
