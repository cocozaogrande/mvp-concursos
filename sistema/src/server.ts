import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { openDb, type Db } from './db.js';
import { config, usaMock } from './config.js';
import { esc, igualSeguro, LimiteTentativas, CABECALHOS_SEGURANCA, redigirSegredos } from './security.js';
import { ingerirUrl } from './radar/ingest.js';
import path from 'node:path';
import { aprovarTudo, disciplinasDaApostila, getApostila, gerarResumos, gerarQuestoes } from './pipeline/generate.js';
import { gerarPlano } from './pipeline/plano.js';
import { importarConteudo } from './conteudo/importar.js';
import { ROOT } from './config.js';

// Pré-visualização do markdown gerado (resumos/enunciados): o autor vê o texto formatado
// (títulos, negrito, callouts) em vez de "##"/"**" crus — o textarea de edição continua
// abaixo, dentro de um <details>, para quem precisar mexer na fonte.
const renderMd = (md: string) => sanitizeHtml(marked.parse(md || '', { async: false }) as string, {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'h4']),
  allowedAttributes: {},
});

const TOKEN = process.env.DASHBOARD_TOKEN || '';
const HOST = process.env.HOST || '127.0.0.1';            // por padrão só local; para expor, use proxy HTTPS (ver SEGURANCA.md)
const PORT = Number(process.env.PORT || 3100);
const STATUS = ['novo', 'selecionado', 'em_producao', 'publicado', 'descartado'];
const limite = new LimiteTentativas();

/* Permite montar o painel sob um subcaminho (ex.: /painel) quando ele divide o domínio
   com outro site (a landing page), sem mudar nada de quem roda na raiz (local/CLI). */
const BASE = (process.env.PAINEL_BASE_PATH || '').replace(/\/+$/, '');
const L = (caminho: string) => BASE + caminho;

/* Sessão sem estado (cookie assinado): necessário porque o painel roda como função serverless —
   cada requisição pode cair numa instância/região diferente, então um Map em memória não é
   compartilhado entre elas (era o motivo do login "não funcionar"). */
const SEGREDO_SESSAO = crypto.createHash('sha256').update(`sessao:${TOKEN}`).digest();
const assinar = (msg: string) => crypto.createHmac('sha256', SEGREDO_SESSAO).update(msg).digest('hex');
function sessaoValida(sid: string | undefined): boolean {
  if (!sid) return false;
  const i = sid.lastIndexOf('.');
  if (i < 0) return false;
  const exp = sid.slice(0, i), assinatura = sid.slice(i + 1);
  if (!/^\d+$/.test(exp) || assinatura.length !== 64) return false;
  return igualSeguro(assinatura, assinar(exp)) && Number(exp) > Date.now();
}
const csrfDe = (sid: string) => assinar(`${sid}:csrf`);

/* Design system do painel: mesma paleta/tipografia da landing (navy/coral/cream), mas só com
   fontes de sistema — a CSP do painel (ver CABECALHOS_SEGURANCA) não libera font-src externo,
   então sem Google Fonts aqui. Tudo inline (style-src 'unsafe-inline' já é liberado). */
const CSS = `
*,*::before,*::after{box-sizing:border-box}
:root{--navy:#10283b;--navy-2:#183b50;--cream:#faf7f0;--paper:#fffdf8;--coral:#f17952;--coral-dark:#d85b37;--teal:#7ca9a4;--muted:#5a6a70;--line:#e3e2d9;--shadow:0 18px 45px rgba(16,40,59,.12);--radius:16px;--sans:'DM Sans',ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--head:'Manrope',ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
html{height:100%}body{margin:0;min-height:100%;background:var(--cream);color:var(--navy);font:15px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
h2,h3{font-family:var(--head);letter-spacing:-.02em;margin:0 0 14px}h2{font-size:21px}h3{font-size:15px;color:var(--navy-2)}
a{color:var(--coral-dark)}
small{color:var(--muted);font-weight:500}
.brand{display:inline-flex;align-items:center;gap:9px;font-family:var(--head);font-weight:800;font-size:17px;letter-spacing:-.02em;color:var(--navy);text-decoration:none;white-space:nowrap}
.brand-mark{width:18px;height:22px;display:inline-flex;align-items:flex-end;gap:2px;transform:rotate(-10deg)}
.brand-mark i{display:block;width:5px;border-radius:1px 1px 2px 2px;background:var(--navy);font-style:normal}
.brand-mark i:nth-child(1){height:16px}.brand-mark i:nth-child(2){height:20px;background:var(--coral)}.brand-mark i:nth-child(3){height:14px}
.brand-dot{color:var(--coral);margin-left:-5px}
.brand-suffix{font-family:var(--sans);font-weight:700;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--line);padding-left:9px;margin-left:2px}
.topbar{position:sticky;top:0;z-index:10;background:rgba(250,247,240,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.topbar-inner{max-width:1120px;margin:0 auto;padding:14px 24px;display:flex;align-items:center;gap:16px}
.spacer{flex:1}
input,select,textarea,button{font:inherit}
input,select,textarea{color:var(--navy);background:#fff;border:1px solid var(--line);border-radius:10px;padding:9px 12px}
input:focus,select:focus,textarea:focus{outline:2px solid var(--coral);outline-offset:1px;border-color:var(--coral)}
textarea{width:100%;min-height:130px;resize:vertical;line-height:1.5;display:block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
button{font-weight:700;border:0;border-radius:10px;padding:9px 16px;background:var(--navy);color:#fff;cursor:pointer;transition:background .15s,transform .05s}
button:hover{background:var(--navy-2)}button:active{transform:scale(.97)}
.btn-primary{background:var(--coral);color:var(--navy)}.btn-primary:hover{background:#fb8c67}
.btn-outline{background:transparent;color:var(--navy);border:1px solid var(--line)}.btn-outline:hover{background:#fff}
.wrap{max-width:1120px;margin:0 auto;padding:28px 24px 72px}
.aviso{display:flex;gap:10px;align-items:flex-start;background:#fff3cd;border:1px solid #f0dca0;color:#6b5405;padding:12px 16px;border-radius:12px;font-size:13px;font-weight:600;margin-bottom:28px}
.funil{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:8px}
.funil-card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:0 1px 2px rgba(16,40,59,.04)}
.funil-icon{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:9px;background:#e3efea;color:#276e6b;font-size:15px;margin-bottom:10px}
.funil-card:nth-child(2) .funil-icon{background:#ffe9d6;color:var(--coral-dark)}
.funil-card:nth-child(3) .funil-icon{background:#e5eafa;color:#435982}
.funil-card:nth-child(4) .funil-icon{background:#dcebe6;color:#246b56}
.funil-card:nth-child(5) .funil-icon{background:#fde1d7;color:var(--coral-dark)}
.funil-card b{display:block;font-family:var(--head);font-size:26px;letter-spacing:-.03em;line-height:1.1}
.funil-card span{font-size:12px;color:var(--muted);font-weight:700}
.import-form{display:flex;gap:10px;flex-wrap:wrap;background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:14px}
.import-form input{flex:1;min-width:240px}
.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}
.table-scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th{text-align:left;background:#f3f1ea;color:var(--muted);font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;font-weight:800;padding:10px 14px;white-space:nowrap}
td{padding:10px 14px;border-top:1px solid var(--line);vertical-align:middle}
tbody tr:hover td{background:#faf8f2}
td form{display:flex;gap:6px;align-items:center}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.01em;white-space:nowrap;background:#ece9e0;color:#5a6a70}
.badge-novo{background:#e5eafa;color:#435982}.badge-selecionado{background:#ffe9d6;color:#9a5a24}.badge-em_producao{background:#fff3cd;color:#7a5b06}
.badge-publicado,.badge-publicada,.badge-revisado,.badge-pdf_pronto,.badge-aprovada{background:#dcebe6;color:#246b56}
.badge-descartado{background:#f3e4e4;color:#9a3b3b}.badge-rascunho{background:#ffe9d6;color:#9a5a24}.badge-mock{background:#ece9e0;color:#6b6358}.badge-manual{background:#dcebe6;color:#246b56}
.empty{padding:28px 14px;text-align:center;color:var(--muted);font-size:13px}
.section{margin-bottom:40px}
.row-form select{min-width:140px}
.pill-links a{margin-right:4px}
.login-shell{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(640px circle at 12% 10%,rgba(241,121,82,.12),transparent 60%),radial-gradient(760px circle at 88% 92%,rgba(124,169,164,.16),transparent 60%),var(--cream)}
.login-card{width:100%;max-width:380px;background:var(--paper);border:1px solid var(--line);border-radius:20px;padding:36px 32px;box-shadow:var(--shadow)}
.login-card .brand{justify-content:center;width:100%;font-size:20px;margin-bottom:6px}
.login-tag{display:block;text-align:center;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:800;margin-bottom:26px}
.login-card label{display:block;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px}
.login-card input{width:100%;margin-bottom:16px;padding:12px 14px}
.login-card button{width:100%;padding:12px;font-size:14px}
.login-error{background:#f8e3e1;border:1px solid #eab9b4;color:#a3362a;padding:10px 14px;border-radius:10px;font-size:13px;font-weight:600;margin-bottom:16px}
.login-foot{text-align:center;margin-top:20px;font-size:12px;color:var(--muted)}
.revisao-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;background:var(--navy);color:#fff;border-radius:var(--radius);padding:20px 24px;margin-bottom:28px}
.revisao-head h2{color:#fff;margin:0}
.revisao-head form button{background:var(--coral);color:var(--navy)}
.revisao-head form button:hover{background:#fb8c67}
.item-card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:18px 20px;margin-bottom:14px}
.item-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px}
.item-head b{font-size:14px}
.item-actions{margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.gabarito-field{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--muted);margin:10px 0}
.gabarito-field input{width:60px;text-align:center;text-transform:uppercase}
.alternativas{background:#f3f1ea;border-radius:8px;padding:10px 12px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--navy-2);white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 10px}
.ruim{background:#f8e3e1;border:1px solid #eab9b4;color:#a3362a;padding:12px 16px;border-radius:12px;font-size:14px;font-weight:600;display:inline-block;margin-bottom:12px}
.md-preview{background:var(--cream);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin-bottom:12px;font-size:14px;line-height:1.65}
.md-preview>:first-child{margin-top:0}.md-preview>:last-child{margin-bottom:0}
.md-preview h1,.md-preview h2,.md-preview h3,.md-preview h4{font-family:var(--head);color:var(--navy);letter-spacing:-.01em;margin:16px 0 8px}
.md-preview h3{font-size:16px}.md-preview p{margin:0 0 10px}.md-preview ul,.md-preview ol{margin:0 0 10px;padding-left:22px}.md-preview li{margin-bottom:4px}
.md-preview strong{color:var(--navy);font-weight:800}
.md-preview blockquote{background:#fff3cd;border-left:4px solid #e0ab2e;color:#6b5405;padding:10px 14px;border-radius:0 10px 10px 0;margin:10px 0;font-size:13.5px}
.md-preview blockquote p{margin:0}
.md-preview code{background:#ece9e0;border-radius:4px;padding:1px 5px;font-size:.9em}
.item-card details{margin-top:4px}
.item-card summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--muted);padding:6px 0;list-style:none}
.item-card summary::-webkit-details-marker{display:none}
.item-card summary::before{content:'▸ ';color:var(--coral-dark)}
.item-card details[open] summary::before{content:'▾ '}
.item-card details textarea{margin-top:8px}
.alt-list{list-style:none;counter-reset:alt;margin:0 0 14px;padding:0;display:grid;gap:7px}
.alt-list li{counter-increment:alt;background:var(--cream);border:1px solid var(--line);border-radius:10px;padding:9px 14px 9px 40px;position:relative;font-size:13.5px}
.alt-list li::before{content:counter(alt,upper-alpha) ')';position:absolute;left:14px;font-weight:800;color:var(--muted)}
.alt-list li.correta{background:#dcebe6;border-color:#bcdccf}.alt-list li.correta::before{color:#246b56}
@media(max-width:640px){.topbar-inner{padding:12px 16px}.wrap{padding:20px 16px 56px}.revisao-head{flex-direction:column;align-items:stretch}}
`;

const ICONES_FUNIL = ['◎', '✳', '▤', '↗', '✓'];
const badge = (s: unknown) => { const v = String(s ?? ''); const slug = v.toLowerCase().replace(/[^a-z0-9_]+/g, '_'); return `<span class="badge badge-${esc(slug)}">${esc(v)}</span>`; };

const page = (titulo: string, corpo: string, csrf = '', variante: 'app' | 'login' = 'app') => {
  const nav = variante === 'login' ? '' : `<header class="topbar"><div class="topbar-inner">
<a class="brand" href="${L('/')}"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>Resumix<span class="brand-dot">.</span><span class="brand-suffix">painel</span></a>
<span class="spacer"></span>
${csrf ? `<form method="post" action="${L('/sair')}"><input type="hidden" name="csrf" value="${csrf}"><button class="btn-outline" type="submit">Sair</button></form>` : ''}
</div></header>`;
  const miolo = variante === 'login' ? corpo : `<main class="wrap">${usaMock() ? '<div class="aviso">⚠ Modo MOCK ativo (sem GEMINI_API_KEY/ANTHROPIC_API_KEY): conteúdo fictício, não publicável.</div>' : ''}${corpo}</main>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)} · Resumix</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body>${nav}${miolo}</body></html>`;
};

function telaEntrar(erro?: string) {
  return page('Entrar', `<div class="login-shell"><div class="login-card">
<a class="brand" href="${L('/')}"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>Resumix<span class="brand-dot">.</span></a>
<span class="login-tag">Painel da operação</span>
${erro ? `<div class="login-error">${esc(erro)}</div>` : ''}
<form method="post" action="${L('/entrar')}">
<label for="token">Token de acesso</label>
<input id="token" name="token" type="password" placeholder="DASHBOARD_TOKEN" autocomplete="current-password" required${erro ? '' : ' autofocus'}>
<button class="btn-primary" type="submit">Entrar</button>
</form>
<p class="login-foot">Acesso restrito à equipe. Uso interno.</p>
</div></div>`, '', 'login');
}

async function painel(db: Db, csrf: string) {
  const funil = (await db.query<any>(`SELECT
    (SELECT count(*)::int FROM editais) capturados,
    (SELECT count(DISTINCT apostila_id)::int FROM resumos) conteudo,
    (SELECT count(*)::int FROM apostilas WHERE status IN ('pdf_pronto','publicada')) pdf,
    (SELECT count(*)::int FROM produtos_kiwify WHERE status='publicado') kiwify,
    (SELECT count(DISTINCT apostila_id)::int FROM anuncios WHERE ativo) anuncio`))[0];
  const editais = await db.query<any>(`SELECT id,orgao,banca,categoria,status,vagas_total,data_prova::text AS prova FROM editais ORDER BY id DESC LIMIT 200`);
  const aps = await db.query<any>(`SELECT a.id,a.titulo,a.status,a.pdf_paginas,a.num_questoes,k.checkout_url,
      round(COALESCE((SELECT sum(custo_usd) FROM geracoes_log g WHERE g.apostila_id=a.id),0)::numeric,4) usd,
      round(COALESCE((SELECT sum(custo_usd) FROM geracoes_log g WHERE g.apostila_id=a.id),0)::numeric*$1,2) brl
    FROM apostilas a LEFT JOIN produtos_kiwify k ON k.apostila_id=a.id ORDER BY a.id DESC`, [config.usdBrl]);
  const [{ usd, brl }] = await db.query<any>(`SELECT round(COALESCE(sum(custo_usd),0)::numeric,4) usd, round(COALESCE(sum(custo_usd),0)::numeric*$1,2) brl FROM geracoes_log`, [config.usdBrl]);
  const f = (n: string, v: number, i: number) => `<div class="funil-card"><span class="funil-icon" aria-hidden="true">${ICONES_FUNIL[i]}</span><b>${v}</b><span>${n}</span></div>`;
  return page('Painel', `<section class="section"><h2>Funil de produção</h2><div class="funil">${f('editais capturados', funil.capturados, 0)}${f('conteúdo gerado', funil.conteudo, 1)}${f('PDF pronto', funil.pdf, 2)}${f('publicado na Kiwify', funil.kiwify, 3)}${f('anúncio ativo', funil.anuncio, 4)}</div></section>
<section class="section"><h2>Importar edital por URL</h2><form class="import-form" method="post" action="${L('/ingerir')}"><input type="hidden" name="csrf" value="${csrf}"><input name="url" type="url" placeholder="https://… (página do edital ou PDF)" required><button class="btn-primary" type="submit">Importar</button></form></section>
<section class="section"><h2>Editais</h2><div class="card table-scroll"><table><tr><th>#</th><th>Órgão</th><th>Banca</th><th>Cat.</th><th>Vagas</th><th>Prova</th><th>Status</th></tr>${editais.length ? editais.map((e) => `<tr><td>${e.id}</td><td>${esc(e.orgao)}</td><td>${esc(e.banca)}</td><td>${esc(e.categoria)}</td><td>${e.vagas_total ?? ''}</td><td>${esc(e.prova)}</td>
<td><form class="row-form" method="post" action="${L(`/edital/${e.id}/status`)}"><input type="hidden" name="csrf" value="${csrf}"><select name="status">${STATUS.map((s) => `<option${s === e.status ? ' selected' : ''}>${s}</option>`).join('')}</select><button type="submit">ok</button></form></td></tr>`).join('') : `<tr><td colspan="7" class="empty">Nenhum edital capturado ainda. Importe um pela URL acima.</td></tr>`}</table></div></section>
<section class="section"><h2>Apostilas e custo de API <small>(total US$ ${usd} ≈ R$ ${brl})</small></h2><div class="card table-scroll"><table><tr><th>#</th><th>Título</th><th>Status</th><th>Págs</th><th>Questões</th><th>Custo US$</th><th>R$</th><th>Links</th></tr>${aps.length ? aps.map((a) => `<tr><td>${a.id}</td><td>${esc(a.titulo)}</td><td>${badge(a.status)}</td><td>${a.pdf_paginas ?? ''}</td><td>${a.num_questoes ?? ''}</td><td>${a.usd}</td><td>${a.brl}</td>
<td class="pill-links"><a href="${L(`/apostila/${a.id}`)}">revisar</a>${a.pdf_paginas ? ` · <a href="${L(`/pdf/${a.id}`)}">PDF</a>` : ''}${a.checkout_url && /^https:\/\//.test(a.checkout_url) ? ` · <a href="${esc(a.checkout_url)}" rel="noopener noreferrer">checkout</a>` : ''}</td></tr>`).join('') : `<tr><td colspan="8" class="empty">Nenhuma apostila em produção ainda.</td></tr>`}</table></div></section>`, csrf);
}

async function revisao(db: Db, id: number, csrf: string) {
  const [a] = await db.query<any>('SELECT * FROM apostilas WHERE id=$1', [id]);
  if (!a) return null;
  const rs = await db.query<any>(`SELECT r.id,r.markdown,r.status,r.origem,t.titulo FROM resumos r JOIN topicos t ON t.id=r.topico_id WHERE r.apostila_id=$1 ORDER BY t.id`, [id]);
  const qs = await db.query<any>(`SELECT q.id,q.enunciado,q.alternativas,q.gabarito,q.comentario,q.status,q.origem FROM questoes q WHERE q.apostila_id=$1 ORDER BY q.disciplina_id,q.ordem`, [id]);
  const h = () => `<input type="hidden" name="csrf" value="${csrf}">`;
  return page('Revisão', `<div class="revisao-head"><h2>${esc(a.titulo)} ${badge(a.status)}</h2>
<form method="post" action="${L(`/apostila/${id}/aprovar`)}">${h()}<button type="submit">Aprovar TUDO (após revisar)</button></form></div>
<section class="section"><h3>Resumos (${rs.length})</h3>${rs.length ? rs.map((r) => `<form class="item-card" method="post" action="${L(`/resumo/${r.id}`)}">${h()}<div class="item-head"><b>${esc(r.titulo)}</b>${badge(r.status)}${badge(r.origem)}</div>
<div class="md-preview">${renderMd(r.markdown)}</div>
<details><summary>Editar markdown</summary><textarea name="markdown">${esc(r.markdown)}</textarea></details>
<div class="item-actions"><button type="submit">Salvar como revisado</button></div></form>`).join('') : `<p class="empty">Nenhum resumo gerado ainda.</p>`}</section>
<section class="section"><h3>Questões (${qs.length})</h3>${qs.length ? qs.map((q) => {
      const alt: Array<{ letra: string; texto: string }> = Array.isArray(q.alternativas) ? q.alternativas : [];
      const altHtml = alt.length
        ? `<ol class="alt-list">${alt.map((o) => `<li${String(o.letra).toUpperCase() === String(q.gabarito).toUpperCase() ? ' class="correta"' : ''}>${esc(o.texto)}</li>`).join('')}</ol>`
        : '';
      return `<form class="item-card" method="post" action="${L(`/questao/${q.id}`)}">${h()}<div class="item-head">${badge(q.status)}${badge(q.origem)}</div>
<div class="md-preview">${renderMd(q.enunciado)}</div>
${altHtml}
<label class="gabarito-field">Gabarito <input name="gabarito" size="3" value="${esc(q.gabarito)}"></label>
<div class="md-preview">${renderMd(q.comentario)}</div>
<details><summary>Editar enunciado / comentário / ver alternativas (JSON)</summary>
<textarea name="enunciado">${esc(q.enunciado)}</textarea>${alt.length ? `<pre class="alternativas">${esc(JSON.stringify(q.alternativas, null, 2))}</pre>` : ''}<textarea name="comentario">${esc(q.comentario)}</textarea></details>
<div class="item-actions"><button type="submit">Salvar como revisado</button></div></form>`;
    }).join('') : `<p class="empty">Nenhuma questão gerada ainda.</p>`}</section>`, csrf);
}

function lerCorpo(req: http.IncomingMessage, max = 1_000_000): Promise<URLSearchParams> {
  return new Promise((res, rej) => {
    let n = 0; const ch: Buffer[] = [];
    req.on('data', (c) => { n += c.length; if (n > max) { rej(new Error('corpo grande demais')); req.destroy(); } else ch.push(c); });
    req.on('end', () => res(new URLSearchParams(Buffer.concat(ch).toString('utf8'))));
    req.on('error', rej);
  });
}
const cookie = (req: http.IncomingMessage, nome: string) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === nome)?.[1];

export type Listener = (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>;

export function criarListener(db: Db): Listener {
  return async (req, res) => {
    const enviar = (status: number, corpo: string, extra: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...CABECALHOS_SEGURANCA, ...extra }); res.end(corpo);
    };
    const redir = (to: string, extra: Record<string, string> = {}) => { res.writeHead(303, { Location: to, ...CABECALHOS_SEGURANCA, ...extra }); res.end(); };
    try {
      const url = new URL(req.url || '/', 'http://x');
      const ip = req.socket.remoteAddress || '?';
      let p = url.pathname;
      if (BASE && (p === BASE || p.startsWith(BASE + '/'))) p = p.slice(BASE.length) || '/';
      if (p === '/health') return enviar(200, 'ok');

      if (p === '/admin/gerar') {    // one-off: regenerar conteúdo com IA, disciplina por disciplina; remover depois de usar; token próprio
        const t = process.env.MONTAR_TOKEN || '';
        if (!t || !igualSeguro(url.searchParams.get('token') || '', t)) return enviar(404, 'não encontrado');
        const apId = Number(url.searchParams.get('apostila') || '1');
        const acao = url.searchParams.get('acao') || '';
        try {
          if (acao === 'reset') {
            await db.query('DELETE FROM questoes WHERE apostila_id=$1', [apId]);
            await db.query('DELETE FROM resumos WHERE apostila_id=$1', [apId]);
            await db.query('DELETE FROM plano_estudos WHERE apostila_id=$1', [apId]);
            await db.query(`UPDATE apostilas SET status='rascunho' WHERE id=$1`, [apId]);
            return enviar(200, 'ok: resetado');
          }
          if (acao === 'discs') {
            const a = await getApostila(db, apId);
            const discs = await disciplinasDaApostila(db, a);
            return enviar(200, discs.map((d: any) => `${d.id}\t${d.nome}`).join('\n'));
          }
          if (acao === 'importar') {    // restaura o conteúdo escrito à mão (sem IA) de conteudo/pcpe-2026/*.json
            const dir = path.join(ROOT, 'conteudo', 'pcpe-2026');
            const grupos = new Map<string, string[]>();
            for (const fn of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
              const k = fn.match(/^\d+/)?.[0] ?? fn;
              grupos.set(k, [...(grupos.get(k) ?? []), path.join(dir, fn)]);
            }
            const linhas: string[] = [];
            for (const g of grupos.values()) { const r = await importarConteudo(db, apId, g); linhas.push(`${r.disciplina}: ${r.topicos} tópicos, ${r.questoes} questões`); }
            return enviar(200, linhas.join('\n'));
          }
          if (acao === 'resumo' || acao === 'questoes') {
            const discId = Number(url.searchParams.get('disciplina'));
            const n = acao === 'resumo' ? await gerarResumos(db, apId, discId) : await gerarQuestoes(db, apId, discId);
            return enviar(200, `ok: ${n}`);
          }
          if (acao === 'plano') { return enviar(200, `ok: ${(await gerarPlano(db, apId)).length} semanas`); }
        } catch (e: any) {
          return enviar(500, redigirSegredos(String(e?.stack || e)));
        }
        return enviar(400, 'acao invalida');
      }

      const sid = cookie(req, 'sid');
      const logado = sessaoValida(sid);

      if (req.method === 'POST') {            // CSRF: Origin deve ser o próprio host + token por sessão
        const origin = req.headers.origin;     // alguns navegadores/extensões mandam "null" (origem opaca) em vez de omitir
        if (origin && origin !== 'null') {
          let host: string | undefined;
          try { host = new URL(origin).host; } catch { return enviar(403, 'origem inválida'); }
          if (host !== req.headers.host) return enviar(403, 'origem inválida');
        }
      }
      if (p === '/entrar' && req.method === 'POST') {
        if (limite.bloqueado(ip)) return enviar(429, telaEntrar('Muitas tentativas. Aguarde alguns minutos.'));
        const f = await lerCorpo(req);
        if (TOKEN && igualSeguro(f.get('token') || '', TOKEN)) {
          limite.ok(ip);
          const exp = Date.now() + 8 * 3600_000;
          const novoSid = `${exp}.${assinar(String(exp))}`;
          return redir(L('/'), { 'Set-Cookie': `sid=${novoSid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}` });
        }
        limite.falha(ip);
        return enviar(401, telaEntrar('Token inválido.'));
      }
      if (!logado) {
        return enviar(200, telaEntrar());
      }
      const csrf = csrfDe(sid!);
      let f: URLSearchParams | null = null;
      if (req.method === 'POST') {
        f = await lerCorpo(req);
        if (!igualSeguro(f.get('csrf') || '', csrf)) return enviar(403, 'csrf inválido');
      }
      let m: RegExpMatchArray | null;

      if (req.method === 'GET' && p === '/') return enviar(200, await painel(db, csrf));
      if (req.method === 'GET' && (m = p.match(/^\/apostila\/(\d+)$/))) {
        const h = await revisao(db, Number(m[1]), csrf); return h ? enviar(200, h) : enviar(404, 'não encontrado');
      }
      if (req.method === 'GET' && (m = p.match(/^\/pdf\/(\d+)$/))) {      // caminho vem do banco, nunca da requisição
        const [a] = await db.query<any>('SELECT pdf_path FROM apostilas WHERE id=$1', [Number(m[1])]);
        if (!a?.pdf_path || !fs.existsSync(a.pdf_path)) return enviar(404, 'sem PDF');
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="apostila-${Number(m[1])}.pdf"`, ...CABECALHOS_SEGURANCA });
        return fs.createReadStream(a.pdf_path).pipe(res) && undefined;
      }
      if (req.method === 'POST' && f) {
        if (p === '/sair') { return redir(L('/'), { 'Set-Cookie': 'sid=; Max-Age=0; Path=/' }); }
        if (p === '/ingerir') {
          try { await ingerirUrl(db, (f.get('url') || '').trim()); } catch (e: any) { return enviar(400, page('Erro', `<div class="ruim">${esc(redigirSegredos(e.message))}</div><p><a href="${L('/')}">← voltar ao painel</a></p>`, csrf)); }
          return redir(L('/'));
        }
        if ((m = p.match(/^\/edital\/(\d+)\/status$/))) {
          const s = f.get('status') || ''; if (!STATUS.includes(s)) return enviar(400, 'status inválido');
          await db.query('UPDATE editais SET status=$2, atualizado_em=now() WHERE id=$1', [Number(m[1]), s]); return redir(L('/'));
        }
        if ((m = p.match(/^\/resumo\/(\d+)$/))) {
          await db.query(`UPDATE resumos SET markdown=$2, status='revisado', origem=CASE WHEN origem='mock' THEN 'mock' ELSE 'manual' END, atualizado_em=now() WHERE id=$1`, [Number(m[1]), (f.get('markdown') || '').slice(0, 20000)]);
          return redir(req.headers.referer ? new URL(req.headers.referer).pathname : '/');
        }
        if ((m = p.match(/^\/questao\/(\d+)$/))) {
          await db.query(`UPDATE questoes SET enunciado=$2, gabarito=$3, comentario=$4, status='revisado', origem=CASE WHEN origem='mock' THEN 'mock' ELSE 'manual' END WHERE id=$1`,
            [Number(m[1]), (f.get('enunciado') || '').slice(0, 5000), (f.get('gabarito') || '').toUpperCase().slice(0, 2), (f.get('comentario') || '').slice(0, 8000)]);
          return redir(req.headers.referer ? new URL(req.headers.referer).pathname : '/');
        }
        if ((m = p.match(/^\/apostila\/(\d+)\/aprovar$/))) { await aprovarTudo(db, Number(m[1])); return redir(L(`/apostila/${m[1]}`)); }
      }
      return enviar(404, 'não encontrado');
    } catch (e: any) {
      console.error('erro:', redigirSegredos(String(e?.stack || e)));
      enviar(500, 'erro interno');                       // nunca devolve stack ao cliente
    }
  };
}

export function criarServidor(db: Db): http.Server {
  return http.createServer(criarListener(db));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!TOKEN || TOKEN.length < 16) { console.error('Defina DASHBOARD_TOKEN (>=16 caracteres) — ex.: openssl rand -hex 24'); process.exit(1); }
  const db = await openDb();
  criarServidor(db).listen(PORT, HOST, () => console.log(`Painel em http://${HOST}:${PORT}`));
}
