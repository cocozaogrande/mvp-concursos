import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Db } from '../db.js';
import { getApostila } from '../pipeline/generate.js';

/** Formato de arquivo de conteúdo redigido pelo agente (sem API). Mesmo destino que a geração via API. */
export const ConteudoSchema = z.object({
  disciplina: z.string().min(2),
  ordem: z.number().int().min(1),
  cargos: z.array(z.string()).min(1).describe('Nomes de cargo (como no edital) que cobram a disciplina'),
  topicos: z.array(z.object({ titulo: z.string().min(3), resumo: z.string().min(150) })).min(1),
  questoes: z.array(z.object({
    topico: z.string(),
    enunciado: z.string().min(30),
    alternativas: z.array(z.string().min(1)).length(5),
    gabarito: z.enum(['A', 'B', 'C', 'D', 'E']),
    comentario: z.string().min(60),
    dificuldade: z.enum(['facil', 'media', 'dificil']),
  })),
});
export type Conteudo = z.infer<typeof ConteudoSchema>;

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** Checagens de qualidade além do schema. Devolve erros (bloqueiam) e avisos. */
export function validarConteudo(c: Conteudo) {
  const erros: string[] = [], avisos: string[] = [];
  const titulos = new Set(c.topicos.map((t) => norm(t.titulo)));
  if (titulos.size !== c.topicos.length) erros.push('tópicos com título duplicado');
  const enun = new Set<string>();
  c.questoes.forEach((q, i) => {
    const id = `${c.disciplina} Q${i + 1}`;
    if (!titulos.has(norm(q.topico))) erros.push(`${id}: tópico "${q.topico}" não existe no arquivo`);
    if (new Set(q.alternativas.map(norm)).size !== 5) erros.push(`${id}: alternativas repetidas`);
    if (enun.has(norm(q.enunciado))) erros.push(`${id}: enunciado repetido`);
    enun.add(norm(q.enunciado));
    if (q.alternativas.some((a) => /^[A-E][).]\s/.test(a))) erros.push(`${id}: alternativa já traz a letra (o sistema numera)`);
    if (/\b(todas as anteriores|nenhuma das anteriores)\b/i.test(q.alternativas.join(' '))) avisos.push(`${id}: "todas/nenhuma das anteriores" (Cebraspe evita)`);
  });
  const dist: Record<string, number> = {};
  for (const q of c.questoes) dist[q.gabarito] = (dist[q.gabarito] ?? 0) + 1;
  if (c.questoes.length >= 8 && Math.max(...Object.values(dist)) / c.questoes.length > 0.4) avisos.push(`gabaritos concentrados: ${JSON.stringify(dist)}`);
  return { erros, avisos, dist };
}

/** Lê um ou mais arquivos da MESMA disciplina e mescla (tópicos e questões são concatenados na ordem dos arquivos). */
export function lerConteudo(arquivos: string[]): Conteudo {
  const partes = arquivos.map((f) => ConteudoSchema.parse(JSON.parse(fs.readFileSync(f, 'utf8'))));
  const [base, ...resto] = partes;
  for (const p of resto) {
    if (p.disciplina !== base.disciplina) throw new Error(`Arquivos de disciplinas diferentes: "${base.disciplina}" x "${p.disciplina}"`);
    base.topicos.push(...p.topicos); base.questoes.push(...p.questoes);
  }
  return base;
}

export async function importarConteudo(db: Db, apostilaId: number, arquivos: string | string[]) {
  const lista = Array.isArray(arquivos) ? arquivos : [arquivos];
  const arquivo = lista.join('+');
  const c = lerConteudo(lista);
  const v = validarConteudo(c);
  if (v.erros.length) throw new Error(`Conteúdo inválido:\n - ${v.erros.join('\n - ')}`);
  const a = await getApostila(db, apostilaId);
  const cargos = await db.query<{ id: number; nome: string }>('SELECT id,nome FROM cargos WHERE edital_id=$1', [a.edital_id]);
  const cargoIds = c.cargos.map((n) => {
    const hit = cargos.find((x) => norm(x.nome).includes(norm(n)) || norm(n).includes(norm(x.nome)));
    if (!hit) throw new Error(`Cargo "${n}" não existe no edital`);
    return hit.id;
  });

  const [disc] = await db.query<{ id: number }>(
    `INSERT INTO disciplinas (edital_id,nome,ordem) VALUES ($1,$2,$3)
     ON CONFLICT (edital_id,nome) DO UPDATE SET ordem=EXCLUDED.ordem RETURNING id`, [a.edital_id, c.disciplina, c.ordem]);
  await db.query('DELETE FROM cargo_disciplinas WHERE disciplina_id=$1', [disc.id]);
  for (const cid of cargoIds) await db.query('INSERT INTO cargo_disciplinas VALUES ($1,$2)', [cid, disc.id]);
  // reimportar substitui o conteúdo desta disciplina nesta apostila (idempotente; permite revisar o arquivo e reimportar)
  await db.query('DELETE FROM questoes WHERE apostila_id=$1 AND disciplina_id=$2', [apostilaId, disc.id]);
  await db.query('DELETE FROM resumos WHERE apostila_id=$1 AND topico_id IN (SELECT id FROM topicos WHERE disciplina_id=$2)', [apostilaId, disc.id]);
  await db.query('DELETE FROM topicos WHERE disciplina_id=$1', [disc.id]);

  const ids = new Map<string, number>();
  let o = 0;
  for (const t of c.topicos) {
    const [r] = await db.query<{ id: number }>('INSERT INTO topicos (disciplina_id,ordem,titulo) VALUES ($1,$2,$3) RETURNING id', [disc.id, ++o, t.titulo]);
    ids.set(norm(t.titulo), r.id);
    await db.query(`INSERT INTO resumos (apostila_id,topico_id,markdown,origem) VALUES ($1,$2,$3,'agente')`, [apostilaId, r.id, t.resumo.trim()]);
  }
  o = 0;
  for (const q of c.questoes) {
    await db.query(
      `INSERT INTO questoes (apostila_id,disciplina_id,topico_id,ordem,tipo,enunciado,alternativas,gabarito,comentario,dificuldade,origem)
       VALUES ($1,$2,$3,$4,'multipla_escolha',$5,$6,$7,$8,$9,'agente')`,
      [apostilaId, disc.id, ids.get(norm(q.topico))!, ++o, q.enunciado.trim(),
       JSON.stringify(q.alternativas.map((texto, i) => ({ letra: 'ABCDE'[i], texto }))), q.gabarito, q.comentario.trim(), q.dificuldade]);
  }
  const nome = lista.map((f) => path.basename(f)).join(' + ');
  for (const [etapa, n] of [['resumo', c.topicos.length], ['questoes', c.questoes.length]] as const) {
    await db.query(
      `INSERT INTO geracoes_log (edital_id,apostila_id,etapa,alvo,modelo,prompt_sistema,prompt_usuario,status)
       VALUES ($1,$2,$3,$4,'agente-sessao','Conteúdo redigido pelo agente em sessão (sem API; custo 0)',$5,'ok')`,
      [a.edital_id, apostilaId, etapa, c.disciplina, `${n} itens importados de ${nome}`]);
  }
  await db.query(`UPDATE apostilas SET status='em_revisao', num_questoes=(SELECT count(*) FROM questoes WHERE apostila_id=$1), atualizado_em=now() WHERE id=$1`, [apostilaId]);
  return { disciplina: c.disciplina, topicos: c.topicos.length, questoes: c.questoes.length, avisos: v.avisos, gabaritos: v.dist };
}

/** O que ainda falta para a apostila: útil no fluxo "agente escreve turno a turno". */
export async function pendencias(db: Db, apostilaId: number) {
  return db.query(
    `SELECT d.ordem, d.nome AS disciplina,
       (SELECT count(*)::int FROM topicos t WHERE t.disciplina_id=d.id) AS topicos,
       (SELECT count(*)::int FROM resumos r JOIN topicos t ON t.id=r.topico_id WHERE r.apostila_id=$1 AND t.disciplina_id=d.id) AS resumos,
       (SELECT count(*)::int FROM questoes q WHERE q.apostila_id=$1 AND q.disciplina_id=d.id) AS questoes
     FROM disciplinas d WHERE d.id IN (SELECT cd.disciplina_id FROM cargo_disciplinas cd WHERE cd.cargo_id = ANY((SELECT cargo_ids FROM apostilas WHERE id=$1)::int[]))
     ORDER BY d.ordem`, [apostilaId]);
}
