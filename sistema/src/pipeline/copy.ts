import { z } from 'zod';
import type { Db } from '../db.js';
import { config } from '../config.js';
import { chamar } from '../llm.js';
import { getEdital } from './edital.js';
import { getApostila } from './generate.js';
import { envolverNaoConfiavel } from '../security.js';

const brl = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (s: string) => s.split('-').reverse().join('/');

export interface FatosAnuncio {
  orgao: string; cargos: string; nivel: string; salario: string; dataProva: string;
  disciplinas: number; paginas: number; questoes: number; banca: string;
}

/** Variante A: template fixo, preenchido deterministicamente (zero risco de alucinar fato). */
export function templateFixo(f: FatosAnuncio): string {
  return `Edital do ${f.orgao} publicado: ${f.cargos}, nível ${f.nivel}, R$ ${f.salario} mais auxílios e prova prevista para ${f.dataProva}. ` +
    `A Apostila Completa traz as ${f.disciplinas} disciplinas do edital em ${f.paginas} páginas, com ${f.questoes} questões comentadas no padrão ${f.banca}. De R$ 79 por R$ 19,90.`;
}

const PROIBIDAS = /aprova[cç][aã]o garantida|garantimos|100%|oficial d[ao]|certificad|vaga garantida|gabarito oficial/i;

/** Toda variante precisa conter todos os fatos exatamente como no edital/PDF e não prometer o que não pode. */
export function validarVariante(txt: string, f: FatosAnuncio): string[] {
  const erros: string[] = [];
  const precisa: [string, string][] = [
    [f.orgao, 'órgão'], [f.salario, 'salário'], [f.dataProva, 'data da prova'], [String(f.disciplinas), 'nº disciplinas'],
    [String(f.paginas), 'nº páginas'], [String(f.questoes), 'nº questões'], [f.banca, 'banca'], ['R$ 79', 'preço cheio'], ['R$ 19,90', 'preço'],
  ];
  for (const [v, nome] of precisa) if (!txt.includes(v)) erros.push(`falta ${nome} (${v})`);
  if (PROIBIDAS.test(txt)) erros.push('contém promessa/afirmação proibida');
  if (txt.length > 600) erros.push('longo demais');
  return erros;
}

/** Cargos com datas diferentes (ex.: Delegado) não podem ser anunciados com a data de outro cargo. */
export function dataProvaTexto(cargos: { nome: string; data_prova?: string | null }[], padrao: string): string {
  const datas = cargos.map((c) => c.data_prova).filter(Boolean) as string[];
  if (!datas.length) return dataBr(padrao);
  const base = datas.slice().sort()[0];
  const difere = cargos.filter((c) => c.data_prova && c.data_prova !== base);
  return dataBr(base) + (difere.length ? ` (${difere.map((c) => `${c.nome}: ${dataBr(c.data_prova!)}`).join('; ')})` : '');
}

const VariantesSchema = z.object({ variantes: z.array(z.string()) });

export async function gerarAnuncios(db: Db, apostilaId: number) {
  const a = await getApostila(db, apostilaId);
  if (!a.pdf_paginas) throw new Error('Gere o PDF final antes (precisamos do nº de páginas real).');
  const e = await getEdital(db, a.edital_id);
  const cargos = await db.query<any>('SELECT *, data_prova::text AS data_prova FROM cargos WHERE id = ANY($1::int[]) ORDER BY id', [a.cargo_ids]);
  const [{ n }] = await db.query<{ n: number }>(
    'SELECT count(DISTINCT disciplina_id)::int AS n FROM cargo_disciplinas WHERE cargo_id = ANY($1::int[])', [a.cargo_ids]);
  const sal = cargos.map((c: any) => Number(c.salario)).filter(Boolean);
  const salMin = sal.length ? Math.min(...sal) : Number(e.salario_min), salMax = sal.length ? Math.max(...sal) : Number(e.salario_max);
  const provas = cargos.map((c: any) => c.data_prova).filter(Boolean).sort();
  const nomes = cargos.map((c: any) => c.nome);
  const f: FatosAnuncio = {
    orgao: e.sigla_orgao ? `${e.orgao} (${e.sigla_orgao})` : e.orgao,
    cargos: nomes.length > 1 ? nomes.slice(0, -1).join(', ') + ' e ' + nomes.at(-1) : nomes[0],
    nivel: e.nivel ?? 'superior', salario: salMax && salMax !== salMin ? `${brl(salMin)} a R$ ${brl(salMax)}` : brl(salMin),
    dataProva: dataProvaTexto(cargos, e.data_prova_s), disciplinas: n, paginas: a.pdf_paginas, questoes: a.num_questoes ?? 0, banca: e.banca,
  };
  const base = templateFixo(f);

  const r = await chamar(db, {
    etapa: 'copy', alvo: `anúncio apostila ${apostilaId}`, editalId: e.id, apostilaId, modelo: config.modelos.copy,
    sistema: `Você é redator de anúncios de apostilas de concurso. Reescreva o texto-base em 2 variações para teste A/B (ganchos diferentes: urgência da prova; volume de questões), mantendo EXATAMENTE todos os fatos e números e as expressões "R$ 79" e "R$ 19,90". Não prometa aprovação, não diga que é material oficial, não invente benefícios. Até 500 caracteres cada.`,
    usuario: `Texto-base:\n${envolverNaoConfiavel(base, 2000)}\nDevolva exatamente 2 variantes.`,
    schema: VariantesSchema, maxTokens: 2000,
    mock: () => ({ variantes: [base.replace('Edital do', 'Prova marcada! Edital do'), base.replace('A Apostila Completa traz', 'Treine com a Apostila Completa, que traz')] }),
  });

  const finais = [base, ...r.dados.variantes.slice(0, 2)].map((t, i) => {
    const erros = i === 0 ? [] : validarVariante(t, f);
    return { variante: 'ABC'[i], texto: erros.length ? base : t, fallback: erros.length > 0, erros };
  });
  for (const v of finais) {
    await db.query(
      `INSERT INTO anuncios (apostila_id,variante,texto,geracao_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT (apostila_id,variante) DO UPDATE SET texto=EXCLUDED.texto, geracao_id=EXCLUDED.geracao_id`, [apostilaId, v.variante, v.texto, r.geracaoId]);
  }
  return finais;
}
