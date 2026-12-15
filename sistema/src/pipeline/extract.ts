import { z } from 'zod';
import type { Db } from '../db.js';
import { config, usaMock } from '../config.js';
import { chamar } from '../llm.js';
import { getEdital } from './edital.js';

export const ProgramaSchema = z.object({
  cargos: z.array(z.object({
    nome: z.string(),
    disciplinas: z.array(z.object({
      nome: z.string(),
      num_questoes_prova: z.number().int().nullable().describe('Quantidade de questões desta disciplina na prova objetiva, se constar no edital'),
      topicos: z.array(z.string()).describe('Subtópicos do conteúdo programático, um por item, na ordem do edital'),
    })),
  })),
});
export type Programa = z.infer<typeof ProgramaSchema>;

const SISTEMA = `Você extrai o CONTEÚDO PROGRAMÁTICO de editais de concursos públicos brasileiros.
Regras:
- Use apenas o que está no documento. Não invente disciplinas nem tópicos.
- Separe por cargo. Se vários cargos compartilham o mesmo conteúdo, repita o conteúdo para cada um (use o nome exato do cargo).
- Quebre cada item do programa em tópicos curtos e estudáveis (ex.: "Direito Penal: 1 Princípios..." vira tópicos separados). Preserve a ordem do edital e a terminologia original.
- Considere apenas a prova objetiva (ignore discursiva, TAF, prova oral etc.), salvo se o conteúdo programático delas for o mesmo.
- num_questoes_prova: preencha só se o edital informar quantas questões cada disciplina tem; senão null.`;

export function mockPrograma(nomesCargos: string[]): Programa {
  const base = [
    { nome: 'Noções de Direito', num_questoes_prova: 20, topicos: ['Direito Constitucional: direitos e garantias fundamentais', 'Direito Administrativo: princípios e atos administrativos', 'Direito Penal: teoria do crime'] },
    { nome: 'Conhecimentos Específicos', num_questoes_prova: 40, topicos: ['Legislação especial', 'Processo Penal: inquérito policial', 'Criminologia'] },
  ];
  return { cargos: nomesCargos.map((nome) => ({ nome, disciplinas: base })) };
}

export async function extrairPrograma(db: Db, editalId: number, opts: { texto?: string } = {}) {
  const e = await getEdital(db, editalId);
  const cargos = await db.query<{ id: number; nome: string }>('SELECT id,nome FROM cargos WHERE edital_id=$1 ORDER BY id', [editalId]);
  if (!opts.texto && !e.pdf_path && !usaMock()) throw new Error('Edital sem PDF. Use "baixar" ou informe --pdf/--texto.');

  const usuario = `Edital: ${e.titulo} (${e.orgao}, banca ${e.banca}).
Cargos esperados: ${cargos.map((c) => c.nome).join('; ') || '(identifique no documento)'}.
Extraia o conteúdo programático da prova objetiva de cada cargo.` + (opts.texto ? `\n\nTEXTO DO EDITAL:\n${opts.texto}` : '');

  const r = await chamar(db, {
    etapa: 'extracao', alvo: `edital ${editalId}`, editalId, modelo: config.modelos.extracao,
    sistema: SISTEMA, usuario, schema: ProgramaSchema, pdfPath: opts.texto ? undefined : e.pdf_path,
    maxTokens: 32000, mock: () => mockPrograma(cargos.map((c) => c.nome)),
  });
  await salvarPrograma(db, editalId, r.dados);
  return r;
}

export async function salvarPrograma(db: Db, editalId: number, p: Programa) {
  const cargos = await db.query<{ id: number; nome: string }>('SELECT id,nome FROM cargos WHERE edital_id=$1', [editalId]);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  for (const cp of p.cargos) {
    let cargo = cargos.find((c) => norm(c.nome) === norm(cp.nome));
    if (!cargo) {
      const [n] = await db.query<{ id: number; nome: string }>(
        'INSERT INTO cargos (edital_id,nome) VALUES ($1,$2) ON CONFLICT (edital_id,nome) DO UPDATE SET nome=EXCLUDED.nome RETURNING id,nome', [editalId, cp.nome]);
      cargo = n; cargos.push(n);
    }
    let ordem = 0;
    for (const d of cp.disciplinas) {
      ordem++;
      const [disc] = await db.query<{ id: number }>(
        `INSERT INTO disciplinas (edital_id,nome,ordem,num_questoes_prova) VALUES ($1,$2,$3,$4)
         ON CONFLICT (edital_id,nome) DO UPDATE SET num_questoes_prova = COALESCE(EXCLUDED.num_questoes_prova, disciplinas.num_questoes_prova)
         RETURNING id`, [editalId, d.nome, ordem, d.num_questoes_prova]);
      await db.query('INSERT INTO cargo_disciplinas VALUES ($1,$2) ON CONFLICT DO NOTHING', [cargo.id, disc.id]);
      const ja = await db.query('SELECT 1 FROM topicos WHERE disciplina_id=$1 LIMIT 1', [disc.id]);
      if (ja.length === 0) {
        let o = 0;
        for (const t of d.topicos) await db.query('INSERT INTO topicos (disciplina_id,ordem,titulo) VALUES ($1,$2,$3)', [disc.id, ++o, t]);
      }
    }
  }
}
