// Redistribui a posição da alternativa correta (A–E) de forma balanceada e determinística em arquivos de conteúdo.
// Convenção de redação: a alternativa CORRETA é escrita sempre na 1ª posição e os comentários não citam letras.
// Idempotente: roda sobre qualquer estado e produz um ciclo equilibrado (sem repetição consecutiva da mesma letra).
import fs from 'node:fs';
const ORDEM = [2, 4, 1, 3, 0, 3, 1, 4, 2, 0, 4, 0, 2, 3, 1, 1, 3, 0, 4, 2];   // posições-alvo (0=A…4=E), 4 de cada em 20
for (const f of process.argv.slice(2)) {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  d.questoes.forEach((q: any, i: number) => {
    if (/\b(letra|alternativa|item|op[cç][aã]o)\s+[A-E]\b/i.test(q.comentario)) throw new Error(`${f} Q${i + 1}: comentário cita letra; reescreva sem letras`);
    const certa = q.alternativas['ABCDE'.indexOf(q.gabarito)];
    const outras = q.alternativas.filter((_: string, k: number) => k !== 'ABCDE'.indexOf(q.gabarito));
    const alvo = ORDEM[i % ORDEM.length];
    outras.splice(alvo, 0, certa);
    q.alternativas = outras; q.gabarito = 'ABCDE'[alvo];
  });
  fs.writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
  const dist: Record<string, number> = {}; d.questoes.forEach((q: any) => (dist[q.gabarito] = (dist[q.gabarito] ?? 0) + 1));
  console.log(f.split('/').pop(), d.questoes.length, JSON.stringify(dist));
}
