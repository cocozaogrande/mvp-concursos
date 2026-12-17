import http from 'node:http';
import crypto from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import type { Db } from './db.js';
import { config } from './config.js';
import { esc, igualSeguro, LimiteTentativas, CABECALHOS_SEGURANCA, redigirSegredos } from './security.js';

const renderMd = (md: string) => sanitizeHtml(marked.parse(md || '', { async: false }) as string, {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'h4']),
  allowedAttributes: {},
});

const SEGREDO = crypto.createHash('sha256').update(`aluno-sessao:${config.kiwifyWebhookToken || 'resumix-fallback'}`).digest();
const assinar = (msg: string) => crypto.createHmac('sha256', SEGREDO).update(msg).digest('hex');
const DIAS_SESSAO = 60;

function cookie(req: http.IncomingMessage, nome: string): string | undefined {
  const raw = req.headers.cookie; if (!raw) return undefined;
  for (const par of raw.split(';')) { const i = par.indexOf('='); if (i < 0) continue; if (par.slice(0, i).trim() === nome) return decodeURIComponent(par.slice(i + 1).trim()); }
  return undefined;
}
function sessaoEmail(sid: string | undefined): string | null {
  if (!sid) return null;
  const partes = sid.split('.');
  if (partes.length !== 3) return null;
  const [emailB64, exp, assinatura] = partes;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  if (!igualSeguro(assinatura, assinar(`${emailB64}.${exp}`))) return null;
  try { return Buffer.from(emailB64, 'base64url').toString('utf8'); } catch { return null; }
}
function novaSessao(email: string) {
  const emailB64 = Buffer.from(email, 'utf8').toString('base64url');
  const exp = Date.now() + DIAS_SESSAO * 86400_000;
  return `${emailB64}.${exp}.${assinar(`${emailB64}.${exp}`)}`;
}

const limite = new LimiteTentativas(8, 15 * 60_000);
const norm = (s: string) => s.trim().toLowerCase();

const CSS = `
*,*::before,*::after{box-sizing:border-box}
:root{--navy:#10283b;--navy-2:#183b50;--cream:#faf7f0;--paper:#fffdf8;--coral:#f17952;--coral-dark:#d85b37;--teal:#7ca9a4;--muted:#5a6a70;--line:#e3e2d9;--shadow:0 18px 45px rgba(16,40,59,.12);--radius:16px;--sans:'DM Sans',ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--head:'Manrope',ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
html{height:100%}body{margin:0;min-height:100%;background:var(--cream);color:var(--navy);font:15px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--head);letter-spacing:-.02em;margin:0 0 14px}h1{font-size:26px}h2{font-size:20px}h3{font-size:16px;color:var(--navy-2)}
a{color:var(--coral-dark)}
.brand{display:inline-flex;align-items:center;gap:9px;font-family:var(--head);font-weight:800;font-size:17px;letter-spacing:-.02em;color:var(--navy);text-decoration:none;white-space:nowrap}
.brand-mark{width:18px;height:22px;display:inline-flex;align-items:flex-end;gap:2px;transform:rotate(-10deg)}
.brand-mark i{display:block;width:5px;border-radius:1px 1px 2px 2px;background:var(--navy);font-style:normal}
.brand-mark i:nth-child(1){height:16px}.brand-mark i:nth-child(2){height:20px;background:var(--coral)}.brand-mark i:nth-child(3){height:14px}
.brand-dot{color:var(--coral);margin-left:-5px}
.topbar{position:sticky;top:0;z-index:10;background:rgba(250,247,240,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.topbar-inner{max-width:880px;margin:0 auto;padding:14px 24px;display:flex;align-items:center;gap:16px}
.spacer{flex:1}
.wrap{max-width:880px;margin:0 auto;padding:28px 24px 72px}
input,select,textarea,button{font:inherit}
input,textarea{color:var(--navy);background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 13px;width:100%}
input:focus,textarea:focus{outline:2px solid var(--coral);outline-offset:1px;border-color:var(--coral)}
textarea{resize:vertical;min-height:90px}
button{font-weight:700;border:0;border-radius:10px;padding:10px 18px;background:var(--coral);color:var(--navy);cursor:pointer}
button:hover{background:#fb8c67}
.btn-outline{background:transparent;color:var(--navy);border:1px solid var(--line);padding:8px 14px}
.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:20px 24px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.disc-card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:18px 20px;text-decoration:none;color:var(--navy);display:block}
.disc-card:hover{border-color:var(--coral)}
.disc-card b{font-family:var(--head);display:block;margin-bottom:4px}
.disc-card span{font-size:12.5px;color:var(--muted)}
.md-body{line-height:1.7}
.md-body h1,.md-body h2,.md-body h3,.md-body h4{font-family:var(--head);color:var(--navy)}
.md-body blockquote{background:#fff3cd;border-left:4px solid #e0ab2e;color:#6b5405;padding:10px 14px;border-radius:0 10px 10px 0;margin:10px 0;font-size:13.5px}
.topico{margin-bottom:30px;padding-bottom:26px;border-bottom:1px solid var(--line)}
.topico:last-child{border-bottom:0}
.alt-list{list-style:none;counter-reset:alt;margin:10px 0 0;padding:0;display:grid;gap:7px}
.alt-list li{counter-increment:alt;background:var(--cream);border:1px solid var(--line);border-radius:10px;padding:9px 14px 9px 40px;position:relative;font-size:13.5px}
.alt-list li::before{content:counter(alt,upper-alpha) ')';position:absolute;left:14px;font-weight:800;color:var(--muted)}
details summary{cursor:pointer;font-weight:700;color:var(--coral-dark);margin-top:8px}
.gabarito{margin-top:10px;padding:10px 14px;background:#dcebe6;border-radius:10px;font-size:13.5px}
.semana{margin-bottom:16px;padding:14px 18px;background:var(--paper);border:1px solid var(--line);border-radius:12px}
.semana b{font-family:var(--head)}
.quiz-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.quiz-score{font-size:12.5px;color:var(--muted);font-weight:700}
.quiz-opt{display:block;width:100%;text-align:left;background:var(--cream);border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin-bottom:8px;font-size:13.5px;font-weight:600;color:var(--navy);cursor:pointer}
.quiz-opt:hover{border-color:var(--coral)}
.quiz-opt.certa{background:#dcebe6;border-color:var(--teal)}
.quiz-opt.errada{background:#f8e3e1;border-color:#eab9b4}
.quiz-opt input{display:none}
.progress{height:6px;background:var(--line);border-radius:4px;overflow:hidden;margin-bottom:18px}
.progress b{display:block;height:100%;background:var(--coral)}
.login-shell{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
.login-card{width:100%;max-width:380px;background:var(--paper);border:1px solid var(--line);border-radius:20px;padding:36px 32px;box-shadow:var(--shadow)}
.login-card .brand{justify-content:center;width:100%;font-size:20px;margin-bottom:6px}
.login-tag{display:block;text-align:center;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:800;margin-bottom:26px}
.login-card label{display:block;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px}
.login-card input{margin-bottom:16px}
.login-error{background:#f8e3e1;border:1px solid #eab9b4;color:#a3362a;padding:10px 14px;border-radius:10px;font-size:13px;font-weight:600;margin-bottom:16px}
.empty{padding:28px 14px;text-align:center;color:var(--muted);font-size:13px}
@media(max-width:640px){.wrap{padding:20px 16px 56px}}
`;

function page(titulo: string, corpo: string, variante: 'app' | 'login' = 'app', base = '') {
  const nav = variante === 'login' ? '' : `<header class="topbar"><div class="topbar-inner">
<a class="brand" href="${base}/"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>Resumix<span class="brand-dot">.</span></a>
<span class="spacer"></span>
<a class="btn-outline" href="${base}/quiz">Quiz</a>
<form method="post" action="${base}/sair" style="margin:0"><button class="btn-outline" type="submit">Sair</button></form>
</div></header>`;
  const miolo = variante === 'login' ? corpo : `<main class="wrap">${corpo}</main>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)} · Resumix</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body>${nav}${miolo}</body></html>`;
}

function telaEntrar(erro?: string, base = '') {
  return page('Entrar', `<div class="login-shell"><div class="login-card">
<a class="brand" href="${base}/"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>Resumix<span class="brand-dot">.</span></a>
<span class="login-tag">Área do aluno</span>
${erro ? `<div class="login-error">${esc(erro)}</div>` : ''}
<form method="post" action="${base}/entrar">
<label for="email">E-mail usado na compra</label>
<input id="email" name="email" type="email" placeholder="voce@email.com" required autofocus>
<button type="submit">Entrar</button>
</form>
<p style="text-align:center;margin-top:18px;font-size:12px;color:var(--muted)">Acesso liberado automaticamente após a confirmação da compra na Kiwify.</p>
</div></div>`, 'login', base);
}

function lerCorpo(req: http.IncomingMessage, max = 50_000): Promise<URLSearchParams> {
  return new Promise((res, rej) => {
    let n = 0; const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => { n += c.length; if (n > max) { rej(new Error('corpo grande demais')); req.destroy(); } else partes.push(c); });
    req.on('end', () => { try { res(new URLSearchParams(Buffer.concat(partes).toString('utf8'))); } catch (e) { rej(e); } });
    req.on('error', rej);
  });
}

async function emailTemAcesso(db: Db, email: string): Promise<number | null> {
  const r = await db.query<{ apostila_id: number | null }>(
    `SELECT apostila_id FROM vendas_kiwify
       WHERE lower(comprador_email) = $1
         AND (status ILIKE '%aprov%' OR status ILIKE '%paid%' OR status ILIKE '%approved%' OR status ILIKE '%completed%' OR evento ILIKE '%aprov%')
       ORDER BY recebido_em DESC LIMIT 1`, [norm(email)]);
  if (!r.length) return null;
  if (r[0].apostila_id) return r[0].apostila_id;
  const [a] = await db.query<{ id: number }>(`SELECT id FROM apostilas WHERE status IN ('aprovada','pdf_pronto','publicada') ORDER BY id LIMIT 1`);
  return a?.id ?? null;
}

export function criarListenerAluno(db: Db) {
  const BASE = (process.env.ALUNO_BASE_PATH || '').replace(/\/+$/, '');
  const L = (caminho: string) => BASE + caminho;

  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const enviar = (status: number, corpo: string) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...CABECALHOS_SEGURANCA }); res.end(corpo); };
    const redir = (to: string, extra: Record<string, string> = {}) => { res.writeHead(303, { Location: to, ...CABECALHOS_SEGURANCA, ...extra }); res.end(); };
    try {
      const url = new URL(req.url || '/', 'http://x');
      const ip = req.socket.remoteAddress || '?';
      let p = url.pathname;
      if (BASE && (p === BASE || p.startsWith(BASE + '/'))) p = p.slice(BASE.length) || '/';
      if (p === '/health') return enviar(200, 'ok');

      if (p === '/entrar' && req.method === 'POST') {
        if (limite.bloqueado(ip)) return enviar(429, telaEntrar('Muitas tentativas. Aguarde alguns minutos.', BASE));
        const f = await lerCorpo(req);
        const email = (f.get('email') || '').trim();
        if (!email) return enviar(400, telaEntrar('Informe o e-mail usado na compra.', BASE));
        const apId = await emailTemAcesso(db, email);
        if (!apId) { limite.falha(ip); return enviar(401, telaEntrar('Não encontramos uma compra aprovada com esse e-mail. Se você acabou de comprar, aguarde alguns minutos e tente de novo.', BASE)); }
        limite.ok(ip);
        return redir(L('/'), { 'Set-Cookie': `aluno=${novaSessao(norm(email))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DIAS_SESSAO * 86400}${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}` });
      }

      const email = sessaoEmail(cookie(req, 'aluno'));
      if (p === '/sair' && req.method === 'POST') return redir(L('/'), { 'Set-Cookie': 'aluno=; Max-Age=0; Path=/' });
      if (!email) return enviar(200, telaEntrar(undefined, BASE));

      const apId = await emailTemAcesso(db, email);
      if (!apId) return enviar(403, page('Acesso', `<div class="card"><p>Não encontramos mais uma compra aprovada para <b>${esc(email)}</b>. Se isso for um engano, fale com o suporte.</p></div>`));

      const [a] = await db.query<any>('SELECT * FROM apostilas WHERE id=$1', [apId]);
      if (!a) return enviar(404, 'apostila não encontrada');

      let m: RegExpMatchArray | null;

      if (req.method === 'GET' && p === '/') {
        const discs = await db.query<any>(
          `SELECT DISTINCT d.id, d.nome, d.ordem,
             (SELECT count(*)::int FROM topicos t WHERE t.disciplina_id=d.id) n_topicos,
             (SELECT count(*)::int FROM questoes q WHERE q.disciplina_id=d.id AND q.apostila_id=$2 AND q.status='aprovado') n_questoes
           FROM disciplinas d JOIN cargo_disciplinas cd ON cd.disciplina_id=d.id
           WHERE cd.cargo_id = ANY($1::int[]) ORDER BY d.ordem, d.id`, [a.cargo_ids, apId]);
        const [plano] = await db.query<any>('SELECT semanas FROM plano_estudos WHERE apostila_id=$1', [apId]);
        return enviar(200, page(a.titulo, `<h1>${esc(a.titulo)}</h1>
<p style="color:var(--muted);margin-top:-8px">Bem-vindo(a)! Estude pelas disciplinas abaixo, pratique com as questões e use o assistente de IA sempre que tiver dúvida.</p>
<h2>Disciplinas</h2>
<div class="grid">${discs.map((d: any) => `<a class="disc-card" href="${L(`/disciplina/${d.id}`)}"><b>${esc(d.nome)}</b><span>${d.n_topicos} tópicos · ${d.n_questoes} questões</span></a>`).join('')}</div>
${plano?.semanas ? `<h2 style="margin-top:36px">Plano de estudos</h2>${(plano.semanas as any[]).map((s) => `<div class="semana"><b>Semana ${s.semana}</b> (${s.inicio} a ${s.fim}) — ${esc(s.foco)}<div style="font-size:13px;color:var(--muted);margin-top:4px">${esc(s.meta)}</div></div>`).join('')}` : ''}`));
      }

      if (req.method === 'GET' && (m = p.match(/^\/disciplina\/(\d+)$/))) {
        const discId = Number(m[1]);
        const [disc] = await db.query<any>('SELECT id,nome FROM disciplinas WHERE id=$1', [discId]);
        if (!disc) return enviar(404, 'disciplina não encontrada');
        const topicos = await db.query<any>(
          `SELECT t.id, t.titulo, r.markdown FROM topicos t
             LEFT JOIN resumos r ON r.topico_id=t.id AND r.apostila_id=$2 AND r.status='aprovado'
           WHERE t.disciplina_id=$1 ORDER BY t.ordem`, [discId, apId]);
        const questoes = await db.query<any>(
          `SELECT id, enunciado, alternativas, gabarito, comentario FROM questoes
             WHERE disciplina_id=$1 AND apostila_id=$2 AND status='aprovado' ORDER BY ordem`, [discId, apId]);
        return enviar(200, page(disc.nome, `<p><a href="${L('/')}">← voltar</a></p><h1>${esc(disc.nome)}</h1>
<h2>Teoria</h2>
${topicos.map((t: any) => `<div class="topico"><h3>${esc(t.titulo)}</h3><div class="md-body">${t.markdown ? renderMd(t.markdown) : '<p class="empty">Resumo ainda não disponível.</p>'}</div></div>`).join('')}
<h2>Questões para praticar (${questoes.length})</h2>
${questoes.length ? questoes.map((q: any, i: number) => {
          const alt: Array<{ letra: string; texto: string }> = Array.isArray(q.alternativas) ? q.alternativas : [];
          const altHtml = alt.length ? `<ol class="alt-list">${alt.map((o) => `<li>${esc(o.letra)}) ${esc(o.texto)}</li>`).join('')}</ol>` : '';
          return `<div class="topico"><b>Questão ${i + 1}</b><div class="md-body">${renderMd(q.enunciado)}</div>${altHtml}
<details><summary>Ver gabarito e comentário</summary><div class="gabarito"><b>Gabarito: ${esc(q.gabarito)}</b><div class="md-body">${renderMd(q.comentario)}</div></div></details></div>`;
        }).join('') : '<p class="empty">Nenhuma questão aprovada ainda nesta disciplina.</p>'}`));
      }

      if (req.method === 'GET' && p === '/quiz') {
        const discs = await db.query<any>(
          `SELECT DISTINCT d.id, d.nome FROM disciplinas d
             JOIN cargo_disciplinas cd ON cd.disciplina_id=d.id
           WHERE cd.cargo_id = ANY($1::int[]) ORDER BY d.ordem, d.id`, [a.cargo_ids]);
        const discIdParam = url.searchParams.get('disciplina');
        const discId = discIdParam ? Number(discIdParam) : null;
        const questoes = await db.query<any>(
          `SELECT id, enunciado, alternativas, gabarito, comentario FROM questoes
             WHERE apostila_id=$1 AND status='aprovado' ${discId ? 'AND disciplina_id=$2' : ''}
           ORDER BY random() LIMIT 20`, discId ? [apId, discId] : [apId]);
        if (!questoes.length) {
          return enviar(200, page('Quiz', `<p><a href="${L('/')}">← voltar</a></p><h1>Quiz</h1><p class="empty">Nenhuma questão disponível ainda${discId ? ' para esta disciplina' : ''}.</p>`));
        }
        const dados = questoes.map((q: any) => ({
          id: q.id,
          enunciado: q.enunciado,
          alternativas: Array.isArray(q.alternativas) ? q.alternativas : [],
          gabarito: q.gabarito,
          comentario: q.comentario,
        }));
        const dadosJson = esc(JSON.stringify(dados));
        return enviar(200, page('Quiz', `<p><a href="${L('/')}">← voltar</a></p>
<div class="quiz-head"><h1 style="margin-bottom:0">Quiz</h1>
<form method="get" action="${L('/quiz')}" style="margin:0">
<select name="disciplina" onchange="this.form.submit()" style="width:auto;padding:6px 10px">
<option value="">Todas as disciplinas</option>
${discs.map((d: any) => `<option value="${d.id}" ${discId === d.id ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}
</select></form></div>
<div class="progress"><b id="barra" style="width:0%"></b></div>
<div id="quiz-app" data-quiz='${dadosJson}'></div>
<script>
(function(){
  var dados = JSON.parse(document.getElementById('quiz-app').getAttribute('data-quiz'));
  var i = 0, acertos = 0;
  var app = document.getElementById('quiz-app');
  var barra = document.getElementById('barra');
  function esc(s){ var d=document.createElement('div'); d.textContent=s||''; return d.innerHTML; }
  function render(){
    barra.style.width = (i/dados.length*100) + '%';
    if (i >= dados.length) {
      app.innerHTML = '<div class="card"><h2>Resultado</h2><p>Você acertou <b>'+acertos+'</b> de <b>'+dados.length+'</b> questões.</p><button onclick="location.reload()">Jogar de novo</button></div>';
      return;
    }
    var q = dados[i];
    var html = '<div class="card"><b>Questão '+(i+1)+' de '+dados.length+'</b><p style="margin-top:10px">'+esc(q.enunciado)+'</p><div id="opts">';
    (q.alternativas||[]).forEach(function(alt, idx){
      html += '<button type="button" class="quiz-opt" data-letra="'+esc(alt.letra)+'" onclick="window.__quizResponder(\\''+alt.letra+'\\')">'+esc(alt.letra)+') '+esc(alt.texto)+'</button>';
    });
    html += '</div><div id="feedback"></div></div>';
    app.innerHTML = html;
  }
  window.__quizResponder = function(letra){
    var q = dados[i];
    var certa = String(letra).toUpperCase() === String(q.gabarito).toUpperCase();
    if (certa) acertos++;
    document.querySelectorAll('.quiz-opt').forEach(function(b){
      b.disabled = true;
      var l = b.getAttribute('data-letra');
      if (String(l).toUpperCase() === String(q.gabarito).toUpperCase()) b.classList.add('certa');
      else if (String(l).toUpperCase() === String(letra).toUpperCase()) b.classList.add('errada');
    });
    var fb = document.getElementById('feedback');
    fb.innerHTML = '<div class="gabarito"><b>'+(certa ? 'Acertou!' : 'Não foi dessa vez.')+' Gabarito: '+esc(q.gabarito)+'</b><p style="margin-top:6px">'+esc(q.comentario||'')+'</p><button style="margin-top:10px" onclick="window.__quizProximo()">Próxima →</button></div>';
  };
  window.__quizProximo = function(){ i++; render(); };
  render();
})();
</script>`));
      }

      return enviar(404, 'não encontrado');
    } catch (e: any) {
      console.error('erro aluno:', redigirSegredos(String(e?.stack || e)));
      enviar(500, 'erro interno');
    }
  };
}
