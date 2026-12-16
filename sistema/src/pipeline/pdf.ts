import fs from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import { PDFDocument } from 'pdf-lib';
import type { Db } from '../db.js';
import { config } from '../config.js';
import { getEdital } from './edital.js';
import { getApostila } from './generate.js';
import { sanitizarHtml } from '../security.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const brl = (n: number | null) => (n == null ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const dataBr = (s?: string | null) => (s ? s.split('-').reverse().join('/') : '—');

export async function montarHtml(db: Db, apostilaId: number, opts: { exigirAprovado: boolean }) {
  const a = await getApostila(db, apostilaId);
  const e = await getEdital(db, a.edital_id);
  const cargos = await db.query<any>('SELECT * FROM cargos WHERE id = ANY($1::int[]) ORDER BY id', [a.cargo_ids]);
  const disc = await db.query<any>(
    `SELECT DISTINCT d.id,d.nome,d.ordem FROM disciplinas d JOIN cargo_disciplinas cd ON cd.disciplina_id=d.id
      WHERE cd.cargo_id = ANY($1::int[]) ORDER BY d.ordem,d.id`, [a.cargo_ids]);
  const resumos = await db.query<any>(
    `SELECT r.*, t.titulo, t.disciplina_id, t.ordem FROM resumos r JOIN topicos t ON t.id=r.topico_id WHERE r.apostila_id=$1 ORDER BY t.ordem`, [apostilaId]);
  const questoes = await db.query<any>('SELECT * FROM questoes WHERE apostila_id=$1 ORDER BY disciplina_id, ordem', [apostilaId]);
  const [plano] = await db.query<any>('SELECT * FROM plano_estudos WHERE apostila_id=$1', [apostilaId]);

  if (opts.exigirAprovado) {
    const pend = resumos.filter((r: any) => r.status !== 'aprovado').length + questoes.filter((q: any) => q.status !== 'aprovado').length;
    if (pend) throw new Error(`${pend} itens ainda não aprovados. Revise/aprove antes de montar o PDF final (ou use --rascunho).`);
    if (resumos.some((r: any) => r.origem === 'mock') || questoes.some((q: any) => q.origem === 'mock'))
      throw new Error('Há conteúdo MOCK (gerado sem API). Não pode virar PDF final. Use --rascunho para testar o layout.');
  }
  const marcaRascunho = !opts.exigirAprovado;

  const secoes: string[] = [];
  const toc: string[] = [];
  if (plano) toc.push('<li><a href="#plano">Plano de estudos</a></li>');
  disc.forEach((d: any, i: number) => {
    toc.push(`<li><a href="#d${d.id}">${i + 1}. ${esc(d.nome)}</a><ul><li><a href="#d${d.id}-resumo">Resumo teórico</a></li><li><a href="#d${d.id}-q">Questões</a></li><li><a href="#d${d.id}-g">Gabarito comentado</a></li></ul></li>`);
  });

  if (plano) {
    const linhas = (plano.semanas as any[]).map((s) => `
      <tr><td><b>Semana ${s.semana}</b><br><small>${dataBr(s.inicio)} a ${dataBr(s.fim)}</small></td>
      <td><b>${esc(s.foco)}</b>
        <ul>${s.blocos.map((b: any) => `<li><b>${esc(b.disciplina)}</b> (${b.horas}h)${b.topicos?.length ? ': ' + esc(b.topicos.join('; ')) : ''}</li>`).join('')}</ul>
        <small>${esc(s.meta)}</small></td></tr>`).join('');
    secoes.push(`<section id="plano" class="nova-pagina"><h1>Plano de Estudos</h1>
      <p>Cronograma até a prova (${dataBr(e.data_prova_s)}). Ajuste a carga horária à sua rotina, mas mantenha a ordem de revisão.</p>
      <table class="plano">${linhas}</table></section>`);
  }

  disc.forEach((d: any, i: number) => {
    const rs = resumos.filter((r: any) => r.disciplina_id === d.id);
    const qs = questoes.filter((q: any) => q.disciplina_id === d.id);
    const resumoHtml = rs.map((r: any) => sanitizarHtml(marked.parse(r.markdown) as string)).join('\n');
    const qHtml = qs.map((q: any, n: number) => {
      const alts = q.tipo === 'certo_errado'
        ? '<p class="ce">( ) Certo &nbsp;&nbsp; ( ) Errado</p>'
        : `<ol class="alts" type="A">${(q.alternativas ?? []).map((x: any) => `<li>${esc(x.texto)}</li>`).join('')}</ol>`;
      return `<div class="questao"><p><b>${i + 1}.${n + 1}</b> ${esc(q.enunciado)}</p>${alts}</div>`;
    }).join('\n');
    const gHtml = qs.map((q: any, n: number) => `<div class="gab"><p><b>${i + 1}.${n + 1} — Gabarito: ${esc(q.gabarito)}</b></p><p>${esc(q.comentario)}</p></div>`).join('\n');
    secoes.push(`<section id="d${d.id}" class="nova-pagina"><h1>${i + 1}. ${esc(d.nome)}</h1>
      <h2 id="d${d.id}-resumo">Resumo teórico</h2>${resumoHtml}
      <h2 id="d${d.id}-q" class="nova-pagina">Questões — estilo ${esc(e.banca)}</h2>${qHtml}
      <h2 id="d${d.id}-g" class="nova-pagina">Gabarito comentado</h2>${gHtml}</section>`);
  });

  const css = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'templates', 'apostila.css'), 'utf8');
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(a.titulo)}</title><style>${css}</style></head><body>
  <section class="capa">
    ${marcaRascunho ? '<div class="rascunho">RASCUNHO — NÃO DISTRIBUIR</div>' : ''}
    <div class="selo">APOSTILA COMPLETA</div>
    <h1 class="capa-titulo">${esc(e.orgao)}</h1>
    <h2 class="capa-sub">Edital ${esc(e.numero_edital ?? '')} — Banca ${esc(e.banca)}</h2>
    <div class="capa-cargos">${cargos.map((c: any) => `<div>${esc(c.nome)}</div>`).join('')}</div>
    <div class="capa-info">${e.vagas_total ? `${e.vagas_total.toLocaleString('pt-BR')} vagas · ` : ''}Prova: ${dataBr(e.data_prova_s)}${e.data_prova_obs ? ' (' + esc(e.data_prova_obs) + ')' : ''}</div>
    <div class="capa-rodape">${disc.length} disciplinas · ${questoes.length} questões comentadas no padrão ${esc(e.banca)} · plano de estudos</div>
  </section>
  <section class="nova-pagina"><h1>Sumário</h1><ul class="toc">${toc.join('')}</ul>
    <div class="aviso"><b>Aviso:</b> material de estudo independente, produzido com base no edital publicado. Não possui vínculo com o órgão ou a banca organizadora.
    Confira sempre o texto atualizado das leis e o edital oficial. Questões inéditas, elaboradas para treino.</div></section>
  ${secoes.join('\n')}
  </body></html>`;
  return { html, a, e, numQuestoes: questoes.length };
}

function achaChromium() {
  if (config.chromiumPath) return config.chromiumPath;
  for (const p of ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (fs.existsSync(p)) return p;
  const dir = '/opt/pw-browsers';
  if (fs.existsSync(dir)) {
    for (const d of fs.readdirSync(dir).filter((x) => /^chromium-\d+/.test(x))) {
      const p = path.join(dir, d, 'chrome-linux', 'chrome');
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

export async function gerarPdf(db: Db, apostilaId: number, opts: { rascunho?: boolean } = {}) {
  const { html, a, e, numQuestoes } = await montarHtml(db, apostilaId, { exigirAprovado: !opts.rascunho });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: achaChromium(), args: ['--no-sandbox'] });
  try {
    // Defesa em profundidade: sem JavaScript e sem rede (conteúdo vem de LLM/terceiros).
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    await ctx.route('**/*', (r) => (r.request().url().startsWith('data:') || r.request().url() === 'about:blank' ? r.continue() : r.abort()));
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const buf = await page.pdf({
      format: 'A4', printBackground: true, margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' },
      displayHeaderFooter: true,
      headerTemplate: `<div style="font-size:8px;color:#8a99a3;width:100%;text-align:center;font-family:Arial,sans-serif">${esc(a.titulo)}</div>`,
      footerTemplate: '<div style="font-size:9px;color:#8a99a3;width:100%;text-align:center;font-family:Arial,sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
    const paginas = (await PDFDocument.load(buf)).getPageCount();
    const dir = path.join(config.storageDir, 'pdfs');
    fs.mkdirSync(dir, { recursive: true });
    const arquivo = path.join(dir, `apostila-${apostilaId}${opts.rascunho ? '-rascunho' : ''}.pdf`);
    fs.writeFileSync(arquivo, buf);
    if (!opts.rascunho) {
      await db.query(`UPDATE apostilas SET pdf_path=$2, pdf_paginas=$3, num_questoes=$4, status='pdf_pronto', atualizado_em=now() WHERE id=$1`, [apostilaId, arquivo, paginas, numQuestoes]);
    }
    return { arquivo, paginas, numQuestoes, edital: e.titulo };
  } finally {
    await browser.close();
  }
}
