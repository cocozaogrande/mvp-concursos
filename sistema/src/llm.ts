import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { ZodType } from 'zod';
import { config, PRECOS, usaMock } from './config.js';
import type { Db } from './db.js';

export interface ChamadaLLM<T> {
  etapa: 'extracao' | 'resumo' | 'questoes' | 'copy' | 'radar';
  alvo: string;
  editalId?: number | null;
  apostilaId?: number | null;
  modelo: string;
  sistema: string;
  usuario: string;
  schema: ZodType<T>;
  maxTokens?: number;
  pdfPath?: string;                 // anexa PDF (ex.: edital) como documento
  mock: () => T;                    // gerador determinístico usado sem ANTHROPIC_API_KEY
}

export interface ResultadoLLM<T> { dados: T; geracaoId: number; mock: boolean }

export function custoUsd(modelo: string, tin: number, tout: number, cacheRead = 0, cacheWrite = 0) {
  const p = PRECOS[modelo];
  if (!p) return 0;
  return (tin * p.in + tout * p.out + cacheRead * p.in * 0.1 + cacheWrite * p.in * 1.25) / 1_000_000;
}

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ apiKey: config.anthropicKey }));

export async function chamar<T>(db: Db, c: ChamadaLLM<T>): Promise<ResultadoLLM<T>> {
  const t0 = Date.now();
  const log = async (campos: Record<string, unknown>) => {
    const rows = await db.query<{ id: number }>(
      `INSERT INTO geracoes_log (edital_id, apostila_id, etapa, alvo, modelo, prompt_sistema, prompt_usuario, resposta,
         tokens_in, tokens_out, tokens_cache_leitura, tokens_cache_escrita, custo_usd, duracao_ms, status, erro)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [c.editalId ?? null, c.apostilaId ?? null, c.etapa, c.alvo, campos.modelo ?? c.modelo, c.sistema, c.usuario,
       campos.resposta ?? null, campos.tin ?? 0, campos.tout ?? 0, campos.cr ?? 0, campos.cw ?? 0,
       campos.custo ?? 0, Date.now() - t0, campos.status, campos.erro ?? null],
    );
    return rows[0].id;
  };

  if (usaMock()) {
    const dados = c.mock();
    const id = await log({ modelo: 'MOCK', resposta: JSON.stringify(dados), status: 'mock' });
    return { dados, geracaoId: id, mock: true };
  }

  const content: any[] = [];
  if (c.pdfPath) {
    content.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(c.pdfPath).toString('base64') },
    });
  }
  content.push({ type: 'text', text: c.usuario });

  try {
    // Streaming: saídas longas (resumos, listas de questões) estouram timeout HTTP sem ele.
    const stream = getClient().messages.stream({
      model: c.modelo,
      max_tokens: c.maxTokens ?? 32000,
      system: c.sistema,
      output_config: { effort: 'medium', format: zodOutputFormat(c.schema as any) },
      messages: [{ role: 'user', content }],
    } as any);
    const msg: any = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error(`Recusa do modelo: ${JSON.stringify(msg.stop_details)}`);
    if (msg.stop_reason === 'max_tokens') throw new Error('Resposta truncada (max_tokens). Reduza o lote ou aumente maxTokens.');
    const texto = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    const dados = c.schema.parse(JSON.parse(texto));
    const u = msg.usage ?? {};
    const custo = custoUsd(c.modelo, u.input_tokens ?? 0, u.output_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0);
    const id = await log({
      resposta: texto, tin: u.input_tokens, tout: u.output_tokens,
      cr: u.cache_read_input_tokens, cw: u.cache_creation_input_tokens, custo, status: 'ok',
    });
    return { dados, geracaoId: id, mock: false };
  } catch (e: any) {
    await log({ status: 'erro', erro: String(e?.message ?? e) });
    throw e;
  }
}
