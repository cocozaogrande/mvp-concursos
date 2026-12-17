import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const anthropicKey = process.env.ANTHROPIC_API_KEY || '';
const geminiKey = process.env.GEMINI_API_KEY || '';

// Qual provedor de LLM está configurado. Anthropic tem prioridade se ambos estiverem presentes;
// na prática este projeto roda com Gemini (GEMINI_API_KEY), sem usar a API da Anthropic.
export const provedorLLM: 'anthropic' | 'gemini' | null = anthropicKey ? 'anthropic' : geminiKey ? 'gemini' : null;

// Preços em USD por 1M de tokens. Anthropic: tabela oficial, jan/2026. Gemini: estimativa para os
// modelos "flash" em uso aqui — revise se o Google mudar os preços (a conta em uso não tem acesso
// aos modelos 2.5, só à geração mais nova "3.x"/"-latest").
export const PRECOS: Record<string, { in: number; out: number }> = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'gemini-3.5-flash': { in: 0.3, out: 2.5 },
};

const MODELO_PADRAO = provedorLLM === 'gemini' ? 'gemini-3.5-flash' : 'claude-sonnet-5-5';

export const config = {
  databaseUrl: process.env.DATABASE_URL || '',                 // Supabase/Postgres. Vazio => PGlite local
  pgliteDir: process.env.PGLITE_DIR || path.join(ROOT, '.data', 'pglite'),
  anthropicKey,
  geminiKey,
  kiwifyWebhookToken: process.env.KIWIFY_WEBHOOK_TOKEN || '', // token de assinatura do webhook (Kiwify > Apps > Webhooks)
  // Um modelo por etapa. Sobe/desce por variável de ambiente se a qualidade não bastar.
  modelos: {
    extracao: process.env.MODEL_EXTRACAO || MODELO_PADRAO,
    geracao: process.env.MODEL_GERACAO || MODELO_PADRAO,
    copy: process.env.MODEL_COPY || MODELO_PADRAO,
  },
  usdBrl: Number(process.env.USD_BRL || 5.5),
  storageDir: process.env.STORAGE_DIR || path.join(ROOT, 'storage'),
  chromiumPath: process.env.CHROMIUM_PATH || '',               // vazio => detecta
  forcarMock: process.env.LLM_MOCK === '1',
};

export const usaMock = () => config.forcarMock || provedorLLM === null;
