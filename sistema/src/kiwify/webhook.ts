import crypto from 'node:crypto';
import type { Db } from '../db.js';

/**
 * Webhooks de venda da Kiwify (compra_aprovada, compra_reembolsada, chargeback) assinam o corpo cru (HMAC-SHA1,
 * chave = token do webhook) e mandam o resultado em hex no query string `?signature=`. Isso é diferente do
 * esquema Ed25519 dos webhooks de banking/Pix da Kiwify — não confundir.
 */
export function assinaturaValida(corpoCru: Buffer, assinatura: string | null, token: string): boolean {
  if (!token || !assinatura) return false;
  const esperada = crypto.createHmac('sha1', token).update(corpoCru).digest('hex');
  const a = Buffer.from(assinatura, 'utf8');
  const b = Buffer.from(esperada, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Formato exato do payload ainda não confirmado contra um envio real (ver Kiwify > Apps > Webhooks > Logs
 * depois do primeiro evento de teste/venda). Por isso: grava o payload inteiro sempre, e tenta extrair os
 * campos comuns em alguns caminhos possíveis sem quebrar se a forma for outra.
 */
export async function registrarVenda(db: Db, evento: string, payload: any) {
  const orderId = payload?.order_id ?? payload?.order_ref ?? payload?.Order?.order_id ?? payload?.id ?? `sem-id-${Date.now()}`;
  const productId = payload?.Product?.product_id ?? payload?.product?.product_id ?? payload?.product_id ?? null;
  const email = payload?.Customer?.email ?? payload?.customer?.email ?? payload?.email ?? null;
  const nome = payload?.Customer?.full_name ?? payload?.customer?.full_name ?? payload?.customer_name ?? null;
  const valor = payload?.order_price ?? payload?.Commissions?.charge_amount ?? payload?.price ?? null;
  const moeda = payload?.currency ?? payload?.product_currency ?? 'BRL';
  const status = payload?.order_status ?? payload?.status ?? evento;

  let apostilaId: number | null = null;
  if (productId) {
    const r = await db.query<{ apostila_id: number }>('SELECT apostila_id FROM produtos_kiwify WHERE kiwify_product_id=$1', [String(productId)]);
    apostilaId = r[0]?.apostila_id ?? null;
  }

  await db.query(
    `INSERT INTO vendas_kiwify (evento,kiwify_order_id,kiwify_product_id,apostila_id,comprador_email,comprador_nome,valor,moeda,status,payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (kiwify_order_id, evento) DO UPDATE SET status=EXCLUDED.status, payload=EXCLUDED.payload, recebido_em=now()`,
    [evento, String(orderId), productId ? String(productId) : null, apostilaId, email, nome, valor, moeda, status, JSON.stringify(payload ?? {})],
  );
}
