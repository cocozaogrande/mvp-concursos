// Recebe os eventos de venda da Kiwify (compra_aprovada, compra_reembolsada, chargeback) e grava em
// vendas_kiwify para aparecer no funil do painel. Só grava; a entrega do PDF em si é feita pela própria
// área de membros da Kiwify (produto tipo "club"), isso aqui é só para acompanhar vendas no nosso sistema.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { openDb, type Db } from '../sistema/src/db.js';
import { config } from '../sistema/src/config.js';
import { assinaturaValida, registrarVenda } from '../sistema/src/kiwify/webhook.js';

let dbPromise: Promise<Db> | null = null;
function getDb() {
  if (!dbPromise) dbPromise = openDb().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

function lerCorpoCru(req: IncomingMessage, max = 2_000_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let n = 0; const partes: Buffer[] = [];
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('corpo grande demais')); req.destroy(); } else partes.push(c); });
    req.on('end', () => resolve(Buffer.concat(partes)));
    req.on('error', reject);
  });
}

export default async function handler(req: IncomingMessage & { url?: string }, res: ServerResponse) {
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }

  const url = new URL(req.url || '/', 'http://localhost');
  const assinatura = url.searchParams.get('signature');

  const corpoCru = await lerCorpoCru(req);
  if (!assinaturaValida(corpoCru, assinatura, config.kiwifyWebhookToken)) {
    res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ erro: 'assinatura inválida' }));
    return;
  }

  let payload: any;
  try { payload = JSON.parse(corpoCru.toString('utf8')); } catch { payload = {}; }

  // O nome do evento pode vir na query (?evento=) ou em algum campo do corpo, dependendo da versão da Kiwify;
  // tentamos as duas coisas e nunca falhamos por não achar — o payload inteiro fica salvo de qualquer forma.
  const evento = url.searchParams.get('evento') ?? url.searchParams.get('event')
    ?? payload?.webhook_event_type ?? payload?.event ?? payload?.order_status ?? 'desconhecido';

  const db = await getDb();
  await registrarVenda(db, evento, payload);
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true }));
}
