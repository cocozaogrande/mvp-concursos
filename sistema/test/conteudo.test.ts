import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.PGLITE_DIR = 'memory://';
const { openDb } = await import('../src/db.js');
const { seedPcpe } = await import('../src/seed.js');
const { criarApostila } = await import('../src/pipeline/generate.js');
const { importarConteudo, lerConteudo, validarConteudo, pendencias } = await import('../src/conteudo/importar.js');

const DIR = path.join(import.meta.dirname, '..', 'conteudo', 'pcpe-2026');
const arquivos = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(DIR, f));
const porDisciplina = () => {
  const g = new Map<string, string[]>();
  for (const f of arquivos) g.set(path.basename(f).slice(0, 2), [...(g.get(path.basename(f).slice(0, 2)) ?? []), f]);
  return [...g.values()];
};

test('conteúdo do PC-PE: schema, regras de qualidade e gabarito consistente', () => {
  assert.ok(arquivos.length >= 11);
  for (const grupo of porDisciplina()) {
    const c = lerConteudo(grupo);
    const v = validarConteudo(c);
    assert.deepEqual(v.erros, [], `${c.disciplina}: ${v.erros.join('; ')}`);
    for (const q of c.questoes) {
      assert.equal(q.alternativas.length, 5);
      assert.ok(/^[A-E]$/.test(q.gabarito));
      assert.ok(!/\b(letra|alternativa|item|op[cç][aã]o)\s+[A-E]\b/i.test(q.comentario), 'comentário não pode citar letra');
    }
  }
});

test('importação grava origem "agente" em rascunho, é idempotente e respeita cargos exclusivos', async () => {
  const db = await openDb();
  try {
    const edital = (await seedPcpe(db)) as number;
    const ap = await criarApostila(db, edital, [1, 2], 10);
    const apId = typeof ap === 'number' ? ap : (ap as any).id;
    const r1 = [] as any[];
    for (const g of porDisciplina()) r1.push(await importarConteudo(db, apId, g));
    const total = async () => (await db.query<any>('SELECT count(*)::int n FROM questoes WHERE apostila_id=$1', [apId]))[0].n;
    const n1 = await total();
    assert.equal(n1, r1.reduce((s, r) => s + r.questoes, 0));
    // reimportar não duplica
    for (const g of porDisciplina()) await importarConteudo(db, apId, g);
    assert.equal(await total(), n1);
    const o = await db.query<any>(`SELECT DISTINCT origem, status FROM questoes WHERE apostila_id=$1`, [apId]);
    assert.deepEqual(o, [{ origem: 'agente', status: 'rascunho' }]);
    const log = await db.query<any>(`SELECT DISTINCT modelo FROM geracoes_log WHERE apostila_id=$1`, [apId]);
    assert.ok(log.some((l) => l.modelo === 'agente-sessao'));
    // Arquivologia só para Escrivão; Contabilidade só para Agente
    const cd = await db.query<any>(
      `SELECT d.nome, array_agg(c.nome ORDER BY c.nome) cargos FROM cargo_disciplinas cd
       JOIN disciplinas d ON d.id=cd.disciplina_id JOIN cargos c ON c.id=cd.cargo_id GROUP BY d.nome`);
    assert.deepEqual(cd.find((x) => /Arquivologia/.test(x.nome)).cargos.length, 1);
    assert.deepEqual(cd.find((x) => /Contabilidade/.test(x.nome)).cargos.length, 1);
    const pend = await pendencias(db, apId);
    assert.ok(pend.every((p: any) => p.topicos === p.resumos && p.questoes > 0));
  } finally { await db.close(); }
});

test('conteúdo inválido é rejeitado antes de tocar no banco', async () => {
  const db = await openDb();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cont-'));
  try {
    const edital = (await seedPcpe(db)) as number;
    const ap = await criarApostila(db, edital, [1, 2], 10);
    const apId = typeof ap === 'number' ? ap : (ap as any).id;
    const alt = ['um', 'dois', 'três', 'quatro', 'cinco'];
    const base = {
      disciplina: 'Teste', ordem: 99, cargos: ['Agente de Polícia'],
      topicos: [{ titulo: 'Tópico A', resumo: 'x'.repeat(160) }],
      questoes: [{ topico: 'Tópico inexistente', enunciado: 'Enunciado com mais de trinta caracteres.', alternativas: alt, gabarito: 'A', comentario: 'c'.repeat(70), dificuldade: 'facil' }],
    };
    const f = path.join(tmp, '99-teste.json');
    fs.writeFileSync(f, JSON.stringify(base));
    await assert.rejects(importarConteudo(db, apId, f), /não existe no arquivo/);
    fs.writeFileSync(f, JSON.stringify({ ...base, questoes: [{ ...base.questoes[0], topico: 'Tópico A', alternativas: ['a', 'a', 'b', 'c', 'd'] }] }));
    await assert.rejects(importarConteudo(db, apId, f), /alternativas repetidas/);
    fs.writeFileSync(f, JSON.stringify({ ...base, questoes: [{ ...base.questoes[0], topico: 'Tópico A', alternativas: alt.slice(0, 4) }] }));
    await assert.rejects(importarConteudo(db, apId, f));
    assert.equal((await db.query<any>(`SELECT count(*)::int n FROM disciplinas WHERE nome='Teste'`))[0].n, 0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); await db.close(); }
});
