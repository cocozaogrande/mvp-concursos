import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db.js';
import { config } from '../config.js';
import { getApostila } from '../pipeline/generate.js';
import { getEdital } from '../pipeline/edital.js';

export const PRECO = 19.9, PRECO_CHEIO = 79;

/**
 * "Pacote de publicação": tudo que a Kiwify precisa, já validado. A publicação em si (criar produto, anexar PDF)
 * é executada por quem tem credenciais da Kiwify — via ferramentas MCP da Kiwify (assistente) ou API REST (ver KIWIFY.md).
 * Recusa publicar conteúdo mock/não aprovado: nunca vendemos rascunho.
 */
export async function montarPacote(db: Db, apostilaId: number) {
  const a = await getApostila(db, apostilaId);
  const e = await getEdital(db, a.edital_id);
  if (a.status !== 'pdf_pronto' && a.status !== 'publicada') throw new Error(`Apostila está "${a.status}"; precisa de PDF final aprovado.`);
  if (!a.pdf_path || !fs.existsSync(a.pdf_path)) throw new Error('PDF final não encontrado no storage.');
  const anuncios = await db.query<any>('SELECT variante,texto FROM anuncios WHERE apostila_id=$1 ORDER BY variante', [apostilaId]);
  if (!anuncios.length) throw new Error('Gere os anúncios antes (comando: anuncios).');
  const nome = `Apostila Completa ${e.sigla_orgao ?? e.orgao} ${e.titulo.match(/\d{4}/)?.[0] ?? ''} — ${a.titulo.split('—').pop()!.trim()}`.replace(/\s+/g, ' ').slice(0, 255);
  const pacote = {
    apostila_id: apostilaId,
    produto: {
      kind: 'club',                      // área de membros Kiwify: entrega o PDF como anexo de aula (o tipo "digital" não hospeda arquivo)
      name: nome, currency: 'BRL', price: PRECO, preco_cheio_exibicao: PRECO_CHEIO,
      description: anuncios[0].texto.slice(0, 500),                       // limite da Kiwify: 500
    },
    entrega: { curso: nome, modulo: 'Material', aula: 'Baixe sua apostila (PDF)', arquivo: { caminho: a.pdf_path, nome: path.basename(a.pdf_path), bytes: fs.statSync(a.pdf_path).size, mime: 'application/pdf' } },
    anuncios,
    observacoes: ['"De R$ 79" é exibido na página de vendas/anúncio; o preço cobrado no checkout é R$ 19,90.',
                  'Confirme que a página de obrigado/entrega é acessível após o pagamento antes de abrir tráfego.'],
  };
  const dir = path.join(config.storageDir, 'pacotes'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `pacote-${apostilaId}.json`);
  fs.writeFileSync(f, JSON.stringify(pacote, null, 2));
  return { arquivo: f, pacote };
}

export async function registrarPublicacao(db: Db, apostilaId: number, dados: { productId: string; checkoutUrl?: string; clubId?: string }) {
  await db.query(
    `INSERT INTO produtos_kiwify (apostila_id,kiwify_product_id,checkout_url,status,payload) VALUES ($1,$2,$3,'publicado',$4)
     ON CONFLICT (apostila_id) DO UPDATE SET kiwify_product_id=EXCLUDED.kiwify_product_id, checkout_url=EXCLUDED.checkout_url, status='publicado', payload=EXCLUDED.payload, atualizado_em=now()`,
    [apostilaId, dados.productId, dados.checkoutUrl ?? null, JSON.stringify({ club_id: dados.clubId ?? null })]);
  await db.query(`UPDATE apostilas SET status='publicada', atualizado_em=now() WHERE id=$1`, [apostilaId]);
  await db.query(`UPDATE editais SET status='publicado', atualizado_em=now() WHERE id=(SELECT edital_id FROM apostilas WHERE id=$1)`, [apostilaId]);
}
