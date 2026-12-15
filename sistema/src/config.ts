import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Preços em USD por 1M de tokens (fonte: tabela de modelos da Anthropic, jan/2026).
// Revise se a Anthropic mudar a tabela. Cache read = 10% do input; cache write 5min = 125% do input.
export const PRECOS: Record<string, { in: number; out: number }> = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};

export const config = {
  databaseUrl: process.env.DATABASE_URL || '',                 // Supabase/Postgres. Vazio => PGlite local
  pgliteDir: process.env.PGLITE_DIR || path.join(ROOT, '.data', 'pglite'),
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  kiwifyWebhookToken: process.env.KIWIFY_WEBHOOK_TOKEN || '', // token de assinatura do webhook (Kiwify > Apps > Webhooks)
  // Um modelo por etapa. Começa em Sonnet (mais barato); suba para claude-opus-5-5 por etapa se a qualidade não bastar.
  modelos: {
    extracao: process.env.MODEL_EXTRACAO || 'claude-sonnet-5-5',
    geracao: process.env.MODEL_GERACAO || 'claude-sonnet-5-5',
    copy: process.env.MODEL_COPY || 'claude-sonnet-5-5',
  },
  usdBrl: Number(process.env.USD_BRL || 5.5),
  storageDir: process.env.STORAGE_DIR || path.join(ROOT, 'storage'),
  chromiumPath: process.env.CHROMIUM_PATH || '',               // vazio => detecta
  forcarMock: process.env.LLM_MOCK === '1',
};

export const usaMock = () => config.forcarMock || !config.anthropicKey;
