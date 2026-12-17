import { z } from 'zod';
import type { Db } from '../db.js';
import { config } from '../config.js';
import { chamar } from '../llm.js';
import { perfilBanca } from '../bancas.js';
import { getEdital } from './edital.js';

export async function criarApostila(db: Db, editalId: number, cargoIds: number[] | null, questoesPorDisciplina = 20) {
  const e = await getEdital(db, editalId);
  const cargos = await db.query<{ id: number; nome: string }>(
    cargoIds ? 'SELECT id,nome FROM cargos WHERE edital_id=$1 AND id = ANY($2::int[]) ORDER BY id' : 'SELECT id,nome FROM cargos WHERE edital_id=$1 ORDER BY id',
    cargoIds ? [editalId, cargoIds] : [editalId]);
  if (!cargos.length) throw new Error('Nenhum cargo encontrado');
  const titulo = `${e.sigla_orgao ?? e.orgao} ${e.titulo.match(/\d{4}/)?.[0] ?? ''} — ${cargos.map((c) => c.nome).join(' / ')}`.replace(/\s+/g, ' ');
  const [a] = await db.query<{ id: number }>(
    'INSERT INTO apostilas (edital_id,titulo,cargo_ids,questoes_por_disciplina) VALUES ($1,$2,$3,$4) RETURNING id',
    [editalId, titulo, cargos.map((c) => c.id), questoesPorDisciplina]);
  await db.query(`UPDATE editais SET status='em_producao', atualizado_em=now() WHERE id=$1 AND status IN ('novo','selecionado')`, [editalId]);
  return a.id;
}

export async function getApostila(db: Db, id: number) {
  const [a] = await db.query<any>('SELECT * FROM apostilas WHERE id=$1', [id]);
  if (!a) throw new Error(`Apostila ${id} não encontrada`);
  return a;
}

export async function disciplinasDaApostila(db: Db, a: any) {
  return db.query<any>(
    `SELECT DISTINCT d.id, d.nome, d.ordem, d.num_questoes_prova FROM disciplinas d
       JOIN cargo_disciplinas cd ON cd.disciplina_id=d.id WHERE cd.cargo_id = ANY($1::int[]) ORDER BY d.ordem, d.id`, [a.cargo_ids]);
}

// ---------- RESUMOS ----------
const ResumosSchema = z.object({
  resumos: z.array(z.object({ topico_id: z.number().int(), markdown: z.string() })),
});

const SISTEMA_RESUMO = `Você é professor autor de apostilas para concursos públicos brasileiros.
Escreva resumos teóricos no formato de apostila: direto, didático, em português do Brasil, em Markdown.
Padrão de cada resumo: "### Título do tópico", frase de abertura com o conceito central, bullets curtos, termos-chave em **negrito**,
quadro "> **Atenção da banca:**" com pegadinhas e cobranças típicas, e "> **Memorize:**" com 2-4 pontos-síntese.
Regras de integridade (importantes, o material será vendido):
- Cite artigos de lei, súmulas e entendimentos só quando tiver certeza. Na dúvida, descreva o conceito sem numerar o dispositivo.
- Nunca invente número de artigo, súmula ou julgado. Prefira "a lei prevê" a um número incerto.
- Não repita o texto do edital; ensine o conteúdo. 250 a 450 palavras por tópico.`;

export async function gerarResumos(db: Db, apostilaId: number, soDisciplinaId?: number) {
  const a = await getApostila(db, apostilaId);
  const e = await getEdital(db, a.edital_id);
  let feitos = 0;
  for (const d of await disciplinasDaApostila(db, a)) {
    if (soDisciplinaId && d.id !== soDisciplinaId) continue;
    const topicos = await db.query<{ id: number; titulo: string }>(
      `SELECT t.id, t.titulo FROM topicos t WHERE t.disciplina_id=$1
         AND NOT EXISTS (SELECT 1 FROM resumos r WHERE r.apostila_id=$2 AND r.topico_id=t.id) ORDER BY t.ordem`, [d.id, apostilaId]);
    if (!topicos.length) continue;
    const r = await chamar(db, {
      etapa: 'resumo', alvo: d.nome, editalId: e.id, apostilaId, modelo: config.modelos.geracao,
      sistema: SISTEMA_RESUMO,
      usuario: `Concurso: ${e.titulo} — banca ${e.banca}. Disciplina: ${d.nome}.
Escreva o resumo de CADA um dos tópicos abaixo (use o topico_id informado) e devolva em JSON.
Tópicos:
${topicos.map((t) => `- topico_id=${t.id}: ${t.titulo}`).join('\n')}`,
      schema: ResumosSchema, maxTokens: 48000,
      mock: () => ({
        resumos: topicos.map((t) => ({
          topico_id: t.id,
          markdown: `### ${t.titulo}\n\n**[CONTEÚDO DE TESTE — gerado sem API]** Resumo fictício do tópico *${t.titulo}* para validar o fluxo.\n\n- Ponto-chave 1\n- Ponto-chave 2 com **termo em destaque**\n\n> **Atenção da banca:** ${e.banca} costuma cobrar a literalidade.\n\n> **Memorize:** conceito, requisitos, exceções.`,
        })),
      }),
    });
    const validos = new Set(topicos.map((t) => t.id));
    for (const s of r.dados.resumos) {
      if (!validos.has(s.topico_id)) continue;
      await db.query(
        `INSERT INTO resumos (apostila_id,topico_id,markdown,origem,geracao_id) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (apostila_id,topico_id) DO NOTHING`, [apostilaId, s.topico_id, s.markdown, r.mock ? 'mock' : r.origem, r.geracaoId]);
      feitos++;
    }
  }
  return feitos;
}

// ---------- QUESTÕES ----------
const QuestoesSchema = z.object({
  questoes: z.array(z.object({
    topico_id: z.number().int().nullable(),
    enunciado: z.string(),
    alternativas: z.array(z.object({ letra: z.string(), texto: z.string() })).describe('Vazio em itens Certo/Errado'),
    gabarito: z.string().describe('Letra A-E, ou "C"/"E" em Certo/Errado'),
    comentario: z.string().describe('Comentário do gabarito: por que a correta está certa e (em múltipla escolha) por que as demais estão erradas'),
    dificuldade: z.enum(['facil', 'media', 'dificil']),
  })),
});

const TAMANHO_LOTE = 10;

export async function gerarQuestoes(db: Db, apostilaId: number, soDisciplinaId?: number) {
  const a = await getApostila(db, apostilaId);
  const e = await getEdital(db, a.edital_id);
  const banca = perfilBanca(e.banca);
  const fmt: string = e.formato_questao;
  const certoErrado = fmt === 'certo_errado';
  const nAlt = fmt === 'multipla_escolha_4' ? 4 : 5;
  const formato = certoErrado
    ? 'itens CERTO/ERRADO: "alternativas" vazio e "gabarito" = "C" ou "E". Equilibre ~50% C e ~50% E.'
    : `múltipla escolha com ${nAlt} alternativas (letras ${'ABCDE'.slice(0, nAlt).split('').join(', ')}), uma única correta; distribua o gabarito entre as letras.`;
  const SISTEMA = `Você elabora questões inéditas de concursos públicos no estilo exato da banca.
Estilo: ${banca.estilo}
Formato: ${formato}
Regras:
- Questões inéditas e autorais; não reproduza questões reais.
- Cada questão tem UMA resposta defensável; o comentário justifica o gabarito citando o fundamento (conceito/lei) apenas se tiver certeza do dispositivo.
- Nunca invente número de artigo, súmula ou julgado. Em dúvida, comente pelo conceito.
- Varie dificuldade (30% fácil, 50% média, 20% difícil) e cubra os tópicos de forma distribuída.`;

  let total = 0;
  for (const d of await disciplinasDaApostila(db, a)) {
    if (soDisciplinaId && d.id !== soDisciplinaId) continue;
    const [{ n }] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM questoes WHERE apostila_id=$1 AND disciplina_id=$2', [apostilaId, d.id]);
    let faltam = a.questoes_por_disciplina - n;
    if (faltam <= 0) continue;
    const topicos = await db.query<{ id: number; titulo: string }>('SELECT id,titulo FROM topicos WHERE disciplina_id=$1 ORDER BY ordem', [d.id]);
    let ordem = n;
    while (faltam > 0) {
      const lote = Math.min(TAMANHO_LOTE, faltam);
      const r = await chamar(db, {
        etapa: 'questoes', alvo: `${d.nome} (+${lote})`, editalId: e.id, apostilaId, modelo: config.modelos.geracao,
        sistema: SISTEMA,
        usuario: `Concurso: ${e.titulo} — banca ${e.banca}. Disciplina: ${d.nome}.
Gere exatamente ${lote} questões, cobrindo estes tópicos (use topico_id):
${topicos.map((t) => `- topico_id=${t.id}: ${t.titulo}`).join('\n')}
${n + (a.questoes_por_disciplina - n - faltam) > 0 ? 'Já existem questões nesta disciplina: aborde ângulos diferentes.' : ''}`,
        schema: QuestoesSchema, maxTokens: 32000,
        mock: () => ({
          questoes: Array.from({ length: lote }, (_, i) => {
            const t = topicos[(ordem + i) % topicos.length];
            const g = certoErrado ? (i % 2 ? 'E' : 'C') : 'ABCDE'[(ordem + i) % nAlt];
            return {
              topico_id: t.id,
              enunciado: `[TESTE] Questão fictícia ${ordem + i + 1} sobre "${t.titulo}" no estilo ${banca.nome}.`,
              alternativas: certoErrado ? [] : 'ABCDE'.slice(0, nAlt).split('').map((l) => ({ letra: l, texto: `Alternativa ${l} (fictícia)` })),
              gabarito: g, comentario: `Comentário fictício: o gabarito é ${g}.`, dificuldade: (['facil', 'media', 'dificil'] as const)[i % 3],
            };
          }),
        }),
      });
      const ids = new Set(topicos.map((t) => t.id));
      for (const q of r.dados.questoes.slice(0, lote)) {
        await db.query(
          `INSERT INTO questoes (apostila_id,disciplina_id,topico_id,ordem,tipo,enunciado,alternativas,gabarito,comentario,dificuldade,origem,geracao_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [apostilaId, d.id, q.topico_id && ids.has(q.topico_id) ? q.topico_id : null, ++ordem,
           certoErrado ? 'certo_errado' : 'multipla_escolha', q.enunciado,
           certoErrado ? null : JSON.stringify(q.alternativas), q.gabarito.toUpperCase().trim(), q.comentario, q.dificuldade,
           r.mock ? 'mock' : r.origem, r.geracaoId]);
        total++;
      }
      faltam -= lote;
    }
  }
  await db.query(`UPDATE apostilas SET status='em_revisao', num_questoes=(SELECT count(*) FROM questoes WHERE apostila_id=$1), atualizado_em=now() WHERE id=$1`, [apostilaId]);
  return total;
}

// ---------- REVISÃO / APROVAÇÃO ----------
export async function aprovarTudo(db: Db, apostilaId: number) {
  await db.query(`UPDATE resumos SET status='aprovado' WHERE apostila_id=$1`, [apostilaId]);
  await db.query(`UPDATE questoes SET status='aprovado' WHERE apostila_id=$1`, [apostilaId]);
  await db.query(`UPDATE plano_estudos SET status='aprovado' WHERE apostila_id=$1`, [apostilaId]);
  await db.query(`UPDATE apostilas SET status='aprovada', atualizado_em=now() WHERE id=$1`, [apostilaId]);
}
