import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { openDb, type Db } from './db.js';
import { config, usaMock } from './config.js';
import { esc, igualSeguro, LimiteTentativas, CABECALHOS_SEGURANCA, redigirSegredos } from './security.js';
import { ingerirUrl } from './radar/ingest.js';
import { aprovarTudo } from './pipeline/generate.js';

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

const page = (titulo: string, corpo: string, csrf = '') => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:14px system-ui,sans-serif;margin:20px;color:#222}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #ddd;padding:5px 8px;text-align:left;vertical-align:top}
th{background:#f3f3f3}.funil{display:flex;gap:8px;flex-wrap:wrap}.funil div{background:#eef3fa;padding:10px 16px;border-radius:6px}.funil b{font-size:22px;display:block}
.aviso{background:#fff3cd;padding:8px 12px;border-radius:6px}textarea{width:100%;min-height:120px}input,select,button{font:inherit;padding:4px 8px}nav a{margin-right:14px}.ok{color:#0a7a2f}.ruim{color:#b00020}
</style></head><body><nav><a href="${L('/')}">Painel</a>${csrf ? `<form method="post" action="${L('/sair')}" style="display:inline"><input type="hidden" name="csrf" value="${csrf}"><button>Sair</button></form>` : ''}</nav>
${usaMock() ? '<p class="aviso">Modo MOCK ativo (sem ANTHROPIC_API_KEY): conteúdo fictício, não publicável.</p>' : ''}${corpo}</body></html>`;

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
  const f = (n: string, v: number) => `<div><b>${v}</b>${n}</div>`;
  return page('Painel', `<h2>Funil de produção</h2><div class="funil">${f('editais capturados', funil.capturados)}${f('conteúdo gerado', funil.conteudo)}${f('PDF pronto', funil.pdf)}${f('publicado na Kiwify', funil.kiwify)}${f('anúncio ativo', funil.anuncio)}</div>
<h2>Importar edital por URL</h2><form method="post" action="${L('/ingerir')}"><input type="hidden" name="csrf" value="${csrf}"><input name="url" type="url" size="70" placeholder="https://… (página do edital ou PDF)" required><button>Importar</button></form>
<h2>Editais</h2><table><tr><th>#</th><th>Órgão</th><th>Banca</th><th>Cat.</th><th>Vagas</th><th>Prova</th><th>Status</th></tr>${editais.map((e) => `<tr><td>${e.id}</td><td>${esc(e.orgao)}</td><td>${esc(e.banca)}</td><td>${esc(e.categoria)}</td><td>${e.vagas_total ?? ''}</td><td>${esc(e.prova)}</td>
<td><form method="post" action="${L(`/edital/${e.id}/status`)}"><input type="hidden" name="csrf" value="${csrf}"><select name="status">${STATUS.map((s) => `<option${s === e.status ? ' selected' : ''}>${s}</option>`).join('')}</select><button>ok</button></form></td></tr>`).join('')}</table>
<h2>Apostilas e custo de API <small>(total US$ ${usd} ≈ R$ ${brl})</small></h2><table><tr><th>#</th><th>Título</th><th>Status</th><th>Págs</th><th>Questões</th><th>Custo US$</th><th>R$</th><th>Links</th></tr>${aps.map((a) => `<tr><td>${a.id}</td><td>${esc(a.titulo)}</td><td>${esc(a.status)}</td><td>${a.pdf_paginas ?? ''}</td><td>${a.num_questoes ?? ''}</td><td>${a.usd}</td><td>${a.brl}</td>
<td><a href="${L(`/apostila/${a.id}`)}">revisar</a>${a.pdf_paginas ? ` · <a href="${L(`/pdf/${a.id}`)}">PDF</a>` : ''}${a.checkout_url && /^https:\/\//.test(a.checkout_url) ? ` · <a href="${esc(a.checkout_url)}" rel="noopener noreferrer">checkout</a>` : ''}</td></tr>`).join('')}</table>`, csrf);
}

async function revisao(db: Db, id: number, csrf: string) {
  const [a] = await db.query<any>('SELECT * FROM apostilas WHERE id=$1', [id]);
  if (!a) return null;
  const rs = await db.query<any>(`SELECT r.id,r.markdown,r.status,r.origem,t.titulo FROM resumos r JOIN topicos t ON t.id=r.topico_id WHERE r.apostila_id=$1 ORDER BY t.id`, [id]);
  const qs = await db.query<any>(`SELECT q.id,q.enunciado,q.alternativas,q.gabarito,q.comentario,q.status,q.origem FROM questoes q WHERE q.apostila_id=$1 ORDER BY q.disciplina_id,q.ordem`, [id]);
  const h = (n: string) => `<input type="hidden" name="csrf" value="${csrf}">`;
  return page('Revisão', `<h2>${esc(a.titulo)} — ${esc(a.status)}</h2>
<form method="post" action="${L(`/apostila/${id}/aprovar`)}">${h('')}<button>Aprovar TUDO (após revisar)</button></form>
<h3>Resumos (${rs.length})</h3>${rs.map((r) => `<form method="post" action="${L(`/resumo/${r.id}`)}">${h('')}<b>${esc(r.titulo)}</b> [${esc(r.status)} · ${esc(r.origem)}]<textarea name="markdown">${esc(r.markdown)}</textarea><button>Salvar como revisado</button></form>`).join('')}
<h3>Questões (${qs.length})</h3>${qs.map((q) => `<form method="post" action="${L(`/questao/${q.id}`)}">${h('')}<p>[${esc(q.status)} · ${esc(q.origem)}]</p>
<textarea name="enunciado">${esc(q.enunciado)}</textarea><pre>${esc(JSON.stringify(q.alternativas))}</pre>Gabarito: <input name="gabarito" size="3" value="${esc(q.gabarito)}"><textarea name="comentario">${esc(q.comentario)}</textarea><button>Salvar como revisado</button></form>`).join('<hr>')}`, csrf);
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
        if (limite.bloqueado(ip)) return enviar(429, page('Bloqueado', '<p>Muitas tentativas. Aguarde.</p>'));
        const f = await lerCorpo(req);
        if (TOKEN && igualSeguro(f.get('token') || '', TOKEN)) {
          limite.ok(ip);
          const exp = Date.now() + 8 * 3600_000;
          const novoSid = `${exp}.${assinar(String(exp))}`;
          return redir(L('/'), { 'Set-Cookie': `sid=${novoSid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}` });
        }
        limite.falha(ip);
        return enviar(401, page('Entrar', `<p class="ruim">Token inválido.</p><a href="${L('/')}">voltar</a>`));
      }
      if (!logado) {
        return enviar(200, page('Entrar', `<h2>Acesso restrito</h2><form method="post" action="${L('/entrar')}"><input name="token" type="password" placeholder="DASHBOARD_TOKEN" autocomplete="current-password" required><button>Entrar</button></form>`));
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
          try { await ingerirUrl(db, (f.get('url') || '').trim()); } catch (e: any) { return enviar(400, page('Erro', `<p class="ruim">${esc(redigirSegredos(e.message))}</p><a href="${L('/')}">voltar</a>`, csrf)); }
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
