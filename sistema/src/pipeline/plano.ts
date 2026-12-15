import type { Db } from '../db.js';
import { getApostila } from './generate.js';
import { getEdital } from './edital.js';

/** Plano de estudos determinístico: distribui disciplinas por semana até a prova, ponderando nº de questões e de tópicos. Não usa LLM (custo zero, resultado reproduzível). */
export async function gerarPlano(db: Db, apostilaId: number, hoje = new Date()) {
  const a = await getApostila(db, apostilaId);
  const e = await getEdital(db, a.edital_id);
  const prova = e.data_prova_s ? new Date(e.data_prova_s + 'T12:00:00') : null;
  if (!prova) throw new Error('Edital sem data de prova: não dá para montar o plano.');
  const disc = await db.query<any>(
    `SELECT d.id, d.nome, d.num_questoes_prova, (SELECT count(*)::int FROM topicos t WHERE t.disciplina_id=d.id) AS n_topicos
       FROM disciplinas d WHERE d.id IN (SELECT disciplina_id FROM cargo_disciplinas WHERE cargo_id = ANY($1::int[])) ORDER BY d.ordem, d.id`, [a.cargo_ids]);
  const topicos = await db.query<any>('SELECT disciplina_id, titulo FROM topicos WHERE disciplina_id = ANY($1::int[]) ORDER BY ordem', [disc.map((d: any) => d.id)]);

  const dias = Math.max(7, Math.ceil((prova.getTime() - hoje.getTime()) / 86400000));
  const semanas = Math.max(1, Math.ceil(dias / 7));
  const revisaoSem = semanas >= 4 ? Math.max(1, Math.round(semanas * 0.15)) : 0;       // últimas semanas: revisão + simulados
  const semConteudo = semanas - revisaoSem;
  const HORAS_SEMANA = 15;

  // peso = questões da prova (ou tópicos, se ausente) — disciplinas mais cobradas ganham mais horas
  const pesos = disc.map((d: any) => d.num_questoes_prova ?? d.n_topicos ?? 1);
  const somaPesos = pesos.reduce((x: number, y: number) => x + y, 0) || 1;
  const horasTotais = semConteudo * HORAS_SEMANA;
  const horasPorDisc = disc.map((d: any, i: number) => ({ ...d, horas: Math.max(2, Math.round((pesos[i] / somaPesos) * horasTotais)) }));

  // fila de blocos de 1h por disciplina, intercalados proporcionalmente (round-robin ponderado)
  const fila: { disciplina: string; topicos: string[] }[] = [];
  const restante = horasPorDisc.map((d: any) => ({ ...d, resta: d.horas, cursor: 0, tops: topicos.filter((t: any) => t.disciplina_id === d.id).map((t: any) => t.titulo) }));
  while (restante.some((d: any) => d.resta > 0)) {
    for (const d of restante) {
      if (d.resta <= 0) continue;
      const take = Math.min(d.resta, 3);
      const porBloco = Math.max(1, Math.ceil(d.tops.length / Math.max(1, Math.ceil(d.horas / 3))));
      fila.push({ disciplina: d.nome, topicos: d.tops.slice(d.cursor, d.cursor + porBloco) });
      d.cursor += porBloco; d.resta -= take;
    }
  }
  const blocosPorSemana = Math.max(1, Math.ceil(fila.length / Math.max(1, semConteudo)));
  const plano: any[] = [];
  const iniciais = new Date(hoje);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  for (let s = 0; s < semanas; s++) {
    const ini = new Date(iniciais.getTime() + s * 7 * 86400000);
    const fim = new Date(ini.getTime() + 6 * 86400000);
    if (s < semConteudo) {
      const blocos = fila.slice(s * blocosPorSemana, (s + 1) * blocosPorSemana).map((b) => (b.topicos.length ? { ...b, horas: 3 } : { disciplina: b.disciplina + ' — questões e revisão', topicos: [], horas: 3 }));
      plano.push({ semana: s + 1, inicio: fmt(ini), fim: fmt(fim), foco: 'Teoria + questões', blocos,
        meta: `${HORAS_SEMANA}h: leia os resumos dos blocos, resolva as questões da disciplina e revise os erros.` });
    } else {
      plano.push({ semana: s + 1, inicio: fmt(ini), fim: fmt(fim), foco: 'Revisão final e simulados', blocos: horasPorDisc.map((d: any) => ({ disciplina: d.nome, topicos: [], horas: 2 })),
        meta: 'Refaça as questões que errou, resolva provas anteriores da banca e faça 1 simulado completo.' });
    }
  }
  await db.query(
    `INSERT INTO plano_estudos (apostila_id, semanas) VALUES ($1,$2)
     ON CONFLICT (apostila_id) DO UPDATE SET semanas=EXCLUDED.semanas, status='rascunho', gerado_em=now()`, [apostilaId, JSON.stringify(plano)]);
  return plano;
}
