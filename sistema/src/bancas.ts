// Guia de estilo por banca, injetado nos prompts de geração de questões.
export interface PerfilBanca {
  nome: string;
  formatoPadrao: 'certo_errado' | 'multipla_escolha_4' | 'multipla_escolha_5';
  estilo: string;
}

const PERFIS: Record<string, PerfilBanca> = {
  cebraspe: {
    nome: 'Cebraspe',
    formatoPadrao: 'certo_errado',
    estilo:
      'Cebraspe (ex-CESPE): enunciados técnicos e precisos; em múltipla escolha usa comandos como "Assinale a opção correta", ' +
      '"Acerca de X, assinale a opção correta" e "Com base em Y, assinale a opção incorreta"; alternativas longas e plausíveis, com erro ' +
      'por troca de uma palavra-chave (sempre/nunca/apenas/somente) ou por exceção omitida; cobra literalidade da lei e jurisprudência ' +
      'dominante dos tribunais superiores, e interpretação cuidadosa. Distribua o gabarito entre A–E.',
  },
  fgv: {
    nome: 'FGV',
    formatoPadrao: 'multipla_escolha_5',
    estilo: 'FGV: enunciados contextualizados em casos práticos, alternativas longas e plausíveis, forte cobrança de jurisprudência recente.',
  },
  vunesp: {
    nome: 'VUNESP',
    formatoPadrao: 'multipla_escolha_5',
    estilo: 'VUNESP: enunciados objetivos, cobrança direta da letra da lei e de conceitos, alternativas curtas a médias.',
  },
  fcc: {
    nome: 'FCC',
    formatoPadrao: 'multipla_escolha_5',
    estilo: 'FCC: enunciados diretos, cobrança textual de dispositivos legais, alternativas parecidas entre si.',
  },
  idecan: {
    nome: 'IDECAN',
    formatoPadrao: 'multipla_escolha_5',
    estilo: 'IDECAN: questões diretas, mistura de letra de lei e conceitos, nível médio de dificuldade.',
  },
};

export function perfilBanca(banca: string): PerfilBanca {
  const k = banca.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  for (const key of Object.keys(PERFIS)) if (k.includes(key)) return PERFIS[key];
  return { nome: banca, formatoPadrao: 'multipla_escolha_5', estilo: `${banca}: estilo típico de provas objetivas de concurso público.` };
}
