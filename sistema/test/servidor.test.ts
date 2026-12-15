import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DASHBOARD_TOKEN = 'token-de-teste-1234567890';
process.env.COOKIE_SECURE = '0';
process.env.PGLITE_DIR = 'memory://';
const { openDb } = await import('../src/db.js');
const { criarServidor } = await import('../src/server.js');
const { seedPcpe } = await import('../src/seed.js');

test('dashboard: exige login, CSRF, cabeçalhos de segurança e não vaza erro', async () => {
  const db = await openDb(); await seedPcpe(db);
  const srv = criarServidor(db); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  try {
    let r = await fetch(base + '/', { redirect: 'manual' });
    assert.ok((await r.text()).includes('Acesso restrito'));
    assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.ok(r.headers.get('content-security-policy'));
    r = await fetch(base + '/entrar', { method: 'POST', body: 'token=errado', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 401);
    r = await fetch(base + '/entrar', { method: 'POST', body: 'token=token-de-teste-1234567890', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
    assert.equal(r.status, 303); const ck = r.headers.get('set-cookie')!; assert.ok(/HttpOnly/.test(ck) && /SameSite=Strict/.test(ck));
    const c = ck.split(';')[0];
    r = await fetch(base + '/', { headers: { cookie: c } }); const html = await r.text();
    assert.ok(html.includes('Funil de produção') && html.includes('Polícia Civil de Pernambuco'));
    // POST sem CSRF é rejeitado; com origem estranha também
    r = await fetch(base + '/edital/1/status', { method: 'POST', body: 'status=descartado', headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 403);
    r = await fetch(base + '/edital/1/status', { method: 'POST', body: 'status=descartado&csrf=x', headers: { cookie: c, origin: 'http://evil.com', 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 403);
    const csrf = html.match(/name="csrf" value="([0-9a-f]+)"/)![1];
    r = await fetch(base + '/edital/1/status', { method: 'POST', body: `status=selecionado&csrf=${csrf}`, headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
    assert.equal(r.status, 303);
    assert.equal((await db.query<any>('SELECT status FROM editais WHERE id=1'))[0].status, 'selecionado');
    // SSRF pelo formulário de importação
    r = await fetch(base + '/ingerir', { method: 'POST', body: `url=${encodeURIComponent('http://169.254.169.254/')}&csrf=${csrf}`, headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 400);
    // path traversal / rota inexistente
    r = await fetch(base + '/pdf/1/../../etc/passwd', { headers: { cookie: c } }); assert.ok([404].includes(r.status));
  } finally { srv.close(); await db.close(); }
});
