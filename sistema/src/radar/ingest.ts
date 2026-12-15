import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Db } from '../db.js';
import { config } from '../config.js';
import { chamar } from '../llm.js';
import { fetchSeguro, htmlParaTexto, envolverNaoConfiavel } from '../security.js';
import { criarEdital } from '../pipeline/edital.js';

const Data = z.string().nullable().describe('AAAA-MM-DD ou null se não constar');
export const EditalExtraidoSchema = z.object({
  eh_edital_de_concurso: z.boolean(),
  orgao: z.string().nullable(), sigla_orgao: z.string().nullable(), banca: z.string().nullable(),
  titulo: z.string().nullable(), numero_edital: z.string().nullable(),
  categoria: z.enum(['policia', 'bancario', 'tribunal', 'prefeitura', 'educacao', 'saude', 'outros']).nullable(),
  nivel: z.enum(['fundamental', 'medio', 'superior']).nullable(), uf: z.string().nullable(),
  vagas_total: z.number().int().nullable(), salario_min: z.number().nullable(), salario_max: z.number().nullable(),
  taxa_min: z.number().nullable(), taxa_max: z.number().nullable(),
  inscricao_inicio: Data, inscricao_fim: Data, data_prova: Data,
  url_pdf_edital: z.string().nullable().describe('Link direto do PDF do edital, se aparecer'),
  cargos: z.array(z.object({ nome: z.string(), vagas: z.number().int().nullable(), salario: z.number().nullable() })),
});
export type EditalExtraido = z.infer<typeof EditalExtraidoSchema>;

const SISTEMA = `Você extrai dados estruturados de páginas/notícias sobre editais de concursos públicos brasileiros.
Use SOMENTE o que está no texto. Se um dado não constar, use null. Valores monetários em número (5667.92). Datas AAAA-MM-DD.
Se a página não trata de um edital de concurso aberto/publicado, eh_edital_de_concurso=false.`;

export function categoriaPorTexto(t: string): EditalExtraido['categoria'] {
  const s = t.toLowerCase();
  if (/pol[ií]cia|pf\b|prf|penal|bombeiro/.test(s)) return 'policia';
  if (/banco|caixa|bradesco|banrisul|bnb|bancri/.test(s)) return 'bancario';
  if (/tribunal|tj[a-z]{2}|trt|trf|mpu|minist[eé]rio p[uú]blico/.test(s)) return 'tribunal';
  if (/prefeitura|c[aâ]mara municipal/.test(s)) return 'prefeitura';
  if (/educa[cç][aã]o|professor|secretaria de educa/.test(s)) return 'educacao';
  if (/sa[uú]de|hospital|enfermeir|sus\b/.test(s)) return 'saude';
  return 'outros';
}

/** Heurística sem LLM (modo mock / fallback offline). */
export function extrairHeuristico(texto: string, titulo: string): EditalExtraido {
  const num = (r: RegExp) => { const m = texto.match(r); return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null; };
  const banca = (texto.match(/\b(Cebraspe|CESPE|FGV|VUNESP|FCC|IDECAN|IBFC|Quadrix|AOCP|CESGRANRIO|Instituto AOCP)\b/i) || [])[1] ?? null;
  return {
    eh_edital_de_concurso: /edital|concurso/i.test(texto + titulo),
    orgao: titulo.replace(/\s*[-–|].*$/, '').slice(0, 120) || null, sigla_orgao: null, banca,
    titulo: titulo.slice(0, 200) || null, numero_edital: null, categoria: categoriaPorTexto(texto + titulo), nivel: null, uf: null,
    vagas_total: num(/(\d[\d.]*)\s+vagas/i), salario_min: num(/R\$\s*([\d.]+,\d{2})/), salario_max: null,
    taxa_min: null, taxa_max: null, inscricao_inicio: null, inscricao_fim: null, data_prova: null, url_pdf_edital: null, cargos: [],
  };
}

function linksPdf(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+\.pdf[^"']*)["']/gi)) { try { out.add(new URL(m[1], base).toString()); } catch { /* ignora */ } }
  return [...out];
}

/** Importa um edital a partir de uma URL (página do edital ou PDF direto). Fica com status 'novo'. */
export async function ingerirUrl(db: Db, url: string, fonteId?: number): Promise<{ editalId: number; novo: boolean } | null> {
  const ja = await db.query<{ id: number }>('SELECT id FROM editais WHERE url_edital=$1', [url]);
  if (ja.length) return { editalId: ja[0].id, novo: false };

  const r = await fetchSeguro(url, { aceita: /^(text\/html|application\/xhtml\+xml|application\/pdf)$/, maxBytes: 25 * 1024 * 1024 });
  const ehPdf = r.tipo === 'application/pdf';
  let texto = '', titulo = '', pdfUrl: string | null = ehPdf ? r.url : null, pdfBuf: Buffer | null = ehPdf ? r.corpo : null;
  if (!ehPdf) {
    const html = r.corpo.toString('utf8');
    titulo = htmlParaTexto((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] ?? '');
    texto = htmlParaTexto(html);
    pdfUrl = linksPdf(html, r.url).find((l) => /edital/i.test(l)) ?? linksPdf(html, r.url)[0] ?? null;
  }

  const ex = (await chamar(db, {
    etapa: 'radar', alvo: url, modelo: config.modelos.copy, sistema: SISTEMA,
    usuario: ehPdf ? `Extraia os dados do edital (PDF anexado). URL: ${url}` : `URL: ${r.url}\nTítulo: ${titulo}\n${envolverNaoConfiavel(texto)}`,
    schema: EditalExtraidoSchema, pdfPath: undefined, maxTokens: 4000,
    mock: () => extrairHeuristico(texto, titulo || path.basename(url)),
  })).dados;
  if (!ex.eh_edital_de_concurso) return null;

  const id = await criarEdital(db, {
    orgao: ex.orgao ?? 'Órgão não identificado', sigla_orgao: ex.sigla_orgao ?? undefined, banca: ex.banca ?? 'A definir',
    titulo: ex.titulo ?? titulo ?? url, numero_edital: ex.numero_edital ?? undefined,
    categoria: ex.categoria ?? undefined, nivel: ex.nivel ?? undefined, uf: ex.uf ?? undefined, vagas_total: ex.vagas_total ?? undefined,
    salario_min: ex.salario_min ?? undefined, salario_max: ex.salario_max ?? undefined, taxa_min: ex.taxa_min ?? undefined, taxa_max: ex.taxa_max ?? undefined,
    inscricao_inicio: ex.inscricao_inicio ?? undefined, inscricao_fim: ex.inscricao_fim ?? undefined, data_prova: ex.data_prova ?? undefined,
    url_edital: url, url_pdf: pdfUrl ?? ex.url_pdf_edital ?? undefined,
    cargos: ex.cargos.map((c) => ({ nome: c.nome, vagas: c.vagas ?? undefined, salario: c.salario ?? undefined })),
  });
  if (fonteId) await db.query('UPDATE editais SET fonte_id=$2 WHERE id=$1', [id, fonteId]);
  if (pdfBuf) await salvarPdfEdital(db, id, pdfBuf);
  else if (pdfUrl) await baixarPdfEdital(db, id).catch(() => { /* o PDF pode ser baixado depois */ });
  return { editalId: id, novo: true };
}

async function salvarPdfEdital(db: Db, id: number, buf: Buffer) {
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Arquivo não é um PDF válido');
  const dir = path.join(config.storageDir, 'editais');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `edital-${id}.pdf`);          // nome gerado por nós: nada vindo da URL entra no caminho
  fs.writeFileSync(f, buf);
  await db.query('UPDATE editais SET pdf_path=$2 WHERE id=$1', [id, f]);
}

export async function baixarPdfEdital(db: Db, id: number) {
  const [e] = await db.query<any>('SELECT url_pdf FROM editais WHERE id=$1', [id]);
  if (!e?.url_pdf) throw new Error('Edital sem url_pdf');
  const r = await fetchSeguro(e.url_pdf, { aceita: /^application\/(pdf|octet-stream)$/, maxBytes: 60 * 1024 * 1024 });
  await salvarPdfEdital(db, id, r.corpo);
}

/** Varredura: abre cada fonte ativa, coleta links com cara de edital e ingere os novos. */
export async function varrer(db: Db, limitePorFonte = 10) {
  const fontes = await db.query<any>('SELECT * FROM fontes WHERE ativo');
  const resumo = { fontes: fontes.length, novos: 0, ignorados: 0, erros: 0 };
  for (const f of fontes) {
    try {
      const r = await fetchSeguro(f.url, { aceita: /^text\/html/ });
      const html = r.corpo.toString('utf8');
      const links = new Set<string>();
      for (const m of html.matchAll(/<a\s[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const texto = htmlParaTexto(m[2]);
        if (!/edital|concurso|inscri[cç]/i.test(texto + m[1])) continue;
        try { links.add(new URL(m[1], r.url).toString()); } catch { /* ignora */ }
      }
      let n = 0;
      for (const l of links) {
        if (n++ >= limitePorFonte) break;
        try { const x = await ingerirUrl(db, l, f.id); if (x?.novo) resumo.novos++; else resumo.ignorados++; } catch { resumo.erros++; }
      }
      await db.query('UPDATE fontes SET ultima_varredura=now() WHERE id=$1', [f.id]);
    } catch { resumo.erros++; }
  }
  return resumo;
}
