import type { Db } from '../db.js';

export interface DadosEdital {
  orgao: string; sigla_orgao?: string; banca: string; titulo: string; numero_edital?: string;
  categoria?: string; nivel?: string; uf?: string; vagas_total?: number;
  salario_min?: number; salario_max?: number; taxa_min?: number; taxa_max?: number;
  inscricao_inicio?: string; inscricao_fim?: string; data_prova?: string; data_prova_obs?: string;
  url_edital?: string; url_pdf?: string; formato_questao?: string; dados_extras?: unknown;
  cargos: { nome: string; vagas?: number; salario?: number; taxa_inscricao?: number; nivel?: string; data_prova?: string }[];
}

export async function criarEdital(db: Db, d: DadosEdital): Promise<number> {
  const [e] = await db.query<{ id: number }>(
    `INSERT INTO editais (orgao,sigla_orgao,banca,titulo,numero_edital,categoria,nivel,uf,vagas_total,salario_min,salario_max,
        taxa_min,taxa_max,inscricao_inicio,inscricao_fim,data_prova,data_prova_obs,url_edital,url_pdf,formato_questao,dados_extras)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,COALESCE($20,'multipla_escolha_5'),$21)
     ON CONFLICT (url_edital) DO UPDATE SET atualizado_em = now(), formato_questao = EXCLUDED.formato_questao, dados_extras = EXCLUDED.dados_extras
     RETURNING id`,
    [d.orgao, d.sigla_orgao ?? null, d.banca, d.titulo, d.numero_edital ?? null, d.categoria ?? null, d.nivel ?? null,
     d.uf ?? null, d.vagas_total ?? null, d.salario_min ?? null, d.salario_max ?? null, d.taxa_min ?? null, d.taxa_max ?? null,
     d.inscricao_inicio ?? null, d.inscricao_fim ?? null, d.data_prova ?? null, d.data_prova_obs ?? null,
     d.url_edital ?? null, d.url_pdf ?? null, d.formato_questao ?? null, JSON.stringify(d.dados_extras ?? {})],
  );
  for (const c of d.cargos) {
    await db.query(
      `INSERT INTO cargos (edital_id,nome,vagas,salario,taxa_inscricao,nivel,data_prova) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (edital_id,nome) DO NOTHING`,
      [e.id, c.nome, c.vagas ?? null, c.salario ?? null, c.taxa_inscricao ?? null, c.nivel ?? d.nivel ?? null, c.data_prova ?? d.data_prova ?? null],
    );
  }
  return e.id;
}

export async function getEdital(db: Db, id: number) {
  const [e] = await db.query<any>(
    `SELECT *, data_prova::text AS data_prova_s, inscricao_fim::text AS inscricao_fim_s FROM editais WHERE id=$1`, [id]);
  if (!e) throw new Error(`Edital ${id} não encontrado`);
  return e;
}
