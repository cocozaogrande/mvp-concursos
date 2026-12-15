import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db.js';
import { config, usaMock } from './config.js';
import { seedPcpe } from './seed.js';
import { extrairPrograma, salvarPrograma, ProgramaSchema } from './pipeline/extract.js';
import { criarApostila, gerarResumos, gerarQuestoes, aprovarTudo } from './pipeline/generate.js';
import { gerarPlano } from './pipeline/plano.js';
import { gerarPdf } from './pipeline/pdf.js';
import { gerarAnuncios } from './pipeline/copy.js';
import { ingerirUrl, varrer, baixarPdfEdital } from './radar/ingest.js';
import { importarConteudo, pendencias } from './conteudo/importar.js';
import { montarPacote, registrarPublicacao } from './kiwify/pack.js';

const [, , cmd, ...args] = process.argv;
const flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const has = (n: string) => args.includes(`--${n}`);
const num = (s?: string) => (s ? Number(s) : undefined);

const AJUDA = `Uso: npm run cli -- <comando>
  seed:pcpe                               cria o edital PC-PE 2026 (dados reais informados)
  editais                                 lista editais
  extrair <editalId> [--pdf f.pdf|--texto f.txt|--json programa.json]
  apostila <editalId> [--cargos 1,2] [--questoes 20]   cria apostila
  conteudo:importar <apostilaId> <arq.json>...   importa conteúdo redigido pelo agente (sem API)
  conteudo:pendencias <apostilaId>        o que falta por disciplina
  pcpe:montar [dir]                       seed + apostila (Agente/Escrivão) + importa conteudo/pcpe-2026 + plano (idempotente; usa DATABASE_URL se definido)
  plano <apostilaId>                      (re)gera o plano de estudos
  gerar <apostilaId>                      resumos + questões + plano (idempotente: retoma de onde parou)
  aprovar <apostilaId>                    aprova todo o conteúdo (após revisão)
  pdf <apostilaId> [--rascunho]           monta o PDF
  custos [editalId]                       gasto de API por apostila
  radar:url <url>                         importa edital de uma URL (página ou PDF)
  radar:fonte <nome> <url>                cadastra fonte para varredura
  radar:varrer                            varre as fontes e importa editais novos
  radar:pdf <editalId>                    baixa o PDF do edital (url_pdf)
  anuncios <apostilaId>                   gera 3 variações de copy (exige PDF final)
  pacote <apostilaId>                     monta o pacote de publicação da Kiwify
  publicado <apostilaId> <productId> [checkoutUrl]   registra o produto criado na Kiwify
  rodar <editalId> [--questoes 20]        extrair -> gerar -> aprovar -> pdf rascunho (teste ponta a ponta)
Modo atual: ${usaMock() ? 'MOCK (sem ANTHROPIC_API_KEY — conteúdo fictício, custo zero)' : 'API real'}`;

const db = await openDb();
try {
  switch (cmd) {
    case 'seed:pcpe': console.log('edital id =', await seedPcpe(db)); break;
    case 'editais': console.table(await db.query(`SELECT id,orgao,banca,status,vagas_total,data_prova::text AS prova FROM editais ORDER BY id`)); break;
    case 'extrair': {
      const id = Number(args[0]);
      const pdf = flag('pdf');
      if (pdf) await db.query('UPDATE editais SET pdf_path=$2 WHERE id=$1', [id, path.resolve(pdf)]);
      const json = flag('json');
      if (json) { await salvarPrograma(db, id, ProgramaSchema.parse(JSON.parse(fs.readFileSync(json, 'utf8')))); console.log('programa importado'); break; }
      const texto = flag('texto');
      const r = await extrairPrograma(db, id, { texto: texto ? fs.readFileSync(texto, 'utf8') : undefined });
      console.log(JSON.stringify(r.dados, null, 1).slice(0, 1500)); break;
    }
    case 'apostila': console.log('apostila id =', await criarApostila(db, Number(args[0]), flag('cargos') ? flag('cargos')!.split(',').map(Number) : null, num(flag('questoes')) ?? 20)); break;
    case 'conteudo:importar': {        // arquivos com o mesmo prefixo numérico (04a-, 04b-) pertencem à mesma disciplina
      const grupos = new Map<string, string[]>();
      for (const f of args.slice(1)) { const k = path.basename(f).match(/^\d+/)?.[0] ?? f; grupos.set(k, [...(grupos.get(k) ?? []), f]); }
      for (const fs_ of grupos.values()) console.log(await importarConteudo(db, Number(args[0]), fs_.sort()));
      break;
    }
    case 'pcpe:montar': {
      const dir = path.resolve(args[0] ?? path.join(process.cwd(), 'conteudo', 'pcpe-2026'));
      const editalId = (await seedPcpe(db)) as number;
      const cargos = await db.query<{ id: number }>(`SELECT id FROM cargos WHERE edital_id=$1 AND nome IN ('Agente de Polícia','Escrivão de Polícia') ORDER BY id`, [editalId]);
      const ja = await db.query<{ id: number }>(`SELECT id FROM apostilas WHERE edital_id=$1 ORDER BY id LIMIT 1`, [editalId]);
      const apId = ja[0]?.id ?? await criarApostila(db, editalId, cargos.map((c) => c.id), 12);
      const grupos = new Map<string, string[]>();
      for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) { const k = f.match(/^\d+/)?.[0] ?? f; grupos.set(k, [...(grupos.get(k) ?? []), path.join(dir, f)]); }
      for (const g of grupos.values()) { const r = await importarConteudo(db, apId, g); console.log(r.disciplina, r.topicos, 'tópicos', r.questoes, 'questões'); }
      console.log('semanas no plano:', (await gerarPlano(db, apId)).length, '| apostila id =', apId);
      break;
    }
    case 'conteudo:pendencias': console.table(await pendencias(db, Number(args[0]))); break;
    case 'plano': console.log((await gerarPlano(db, Number(args[0]))).length, 'semanas'); break;
    case 'gerar': {
      const id = Number(args[0]);
      console.log('resumos:', await gerarResumos(db, id));
      console.log('questões:', await gerarQuestoes(db, id));
      console.log('semanas no plano:', (await gerarPlano(db, id)).length); break;
    }
    case 'aprovar': await aprovarTudo(db, Number(args[0])); console.log('aprovado'); break;
    case 'pdf': console.log(await gerarPdf(db, Number(args[0]), { rascunho: has('rascunho') })); break;
    case 'custos':
      console.table(await db.query(
        `SELECT a.id AS apostila, a.titulo, count(g.id)::int AS chamadas, COALESCE(sum(g.tokens_in),0)::int AS tok_in, COALESCE(sum(g.tokens_out),0)::int AS tok_out,
                round(COALESCE(sum(g.custo_usd),0)::numeric,4) AS usd, round(COALESCE(sum(g.custo_usd),0)::numeric * ${config.usdBrl},2) AS brl
           FROM apostilas a LEFT JOIN geracoes_log g ON g.apostila_id=a.id ${args[0] ? 'WHERE a.edital_id=' + Number(args[0]) : ''} GROUP BY a.id,a.titulo ORDER BY a.id`)); break;
    case 'radar:url': console.log(await ingerirUrl(db, args[0])); break;
    case 'radar:fonte': await db.query('INSERT INTO fontes (nome,url) VALUES ($1,$2) ON CONFLICT (url) DO NOTHING', [args[0], args[1]]); console.log('ok'); break;
    case 'radar:varrer': console.log(await varrer(db)); break;
    case 'radar:pdf': await baixarPdfEdital(db, Number(args[0])); console.log('baixado'); break;
    case 'anuncios': console.table(await gerarAnuncios(db, Number(args[0]))); break;
    case 'pacote': { const r = await montarPacote(db, Number(args[0])); console.log('pacote:', r.arquivo); break; }
    case 'publicado': await registrarPublicacao(db, Number(args[0]), { productId: args[1], checkoutUrl: args[2] }); console.log('registrado'); break;
    case 'rodar': {
      const eid = Number(args[0]);
      await extrairPrograma(db, eid);
      const aid = await criarApostila(db, eid, null, num(flag('questoes')) ?? 20);
      await gerarResumos(db, aid); await gerarQuestoes(db, aid); await gerarPlano(db, aid);
      console.log(await gerarPdf(db, aid, { rascunho: true })); break;
    }
    default: console.log(AJUDA);
  }
} finally { await db.close(); }
