import type { Db } from './db.js';
import { criarEdital } from './pipeline/edital.js';

// Dados informados pelo cliente (Edital nº 1/2026 PC-PE). Conferir contra o PDF oficial antes de publicar o anúncio.
export async function seedPcpe(db: Db) {
  return criarEdital(db, {
    orgao: 'Polícia Civil de Pernambuco', sigla_orgao: 'PC-PE', banca: 'Cebraspe',
    titulo: 'Concurso PC-PE 2026 — Edital nº 1/2026', numero_edital: '1/2026',
    categoria: 'policia', nivel: 'superior', uf: 'PE', vagas_total: 1315,
    salario_min: 5667.92, salario_max: 13560.0, taxa_min: 250, taxa_max: 350,
    inscricao_inicio: '2026-10-15', inscricao_fim: '2026-12-16', data_prova: '2027-03-07',
    data_prova_obs: 'Agente e Escrivão em 07/03/2027; Delegado em 14/03/2027',
    url_edital: 'seed:pcpe-2026-edital-1',
    formato_questao: 'certo_errado',   // CONFIRMAR no edital: Cebraspe costuma usar Certo/Errado
    dados_extras: { formato_prova_agente_escrivao: '60 questões: 20 Noções de Direito + 40 Conhecimentos Específicos' },
    cargos: [
      { nome: 'Agente de Polícia', vagas: 1200, salario: 5667.92, taxa_inscricao: 250, data_prova: '2027-03-07' },
      { nome: 'Escrivão de Polícia', vagas: 70, salario: 5667.92, taxa_inscricao: 250, data_prova: '2027-03-07' },
      { nome: 'Delegado de Polícia', vagas: 45, salario: 13560.0, taxa_inscricao: 350, data_prova: '2027-03-14' },
    ],
  });
}
