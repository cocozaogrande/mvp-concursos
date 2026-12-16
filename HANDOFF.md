# Handoff — Resumix (PC-PE 2026)

Este arquivo documenta o estado atual do projeto para quem (pessoa ou outro agente)
pegar o trabalho a partir daqui. Duas frentes dividem o mesmo repositório:

- **Landing page** (raiz do repo: `index.html`, `main.js`, `content.js`, `styles.css`,
  `assets/`) — site de vendas.
- **Backend/operação** (`sistema/`) — pipeline de produção das apostilas + painel
  interno. Trabalhado no branch `claude/happy-fermi-9d5ybx`.

As duas frentes são publicadas juntas, no **mesmo projeto Vercel** (`resumix`), para
que vivam no mesmo domínio: landing na raiz, painel em `/painel`.

## URLs

- **Site (landing):** https://resumix-pcpe.vercel.app/
  (`resumix.vercel.app` pertence a outra conta Vercel, não conseguimos esse domínio;
  `resumix-pcpe.vercel.app` é o alias que ficou disponível no mesmo projeto)
- **Painel interno (operação):** https://resumix-pcpe.vercel.app/painel
  - Login por token (não é usuário/senha). O valor está na env var
    `DASHBOARD_TOKEN` do projeto Vercel `resumix` (Settings → Environment
    Variables) — não está neste arquivo de propósito, por ser um segredo.
  - Acesso sensível: controla edição/aprovação de conteúdo e mostra custo de API.
    Não divulgar.
- **Checkout Kiwify:** https://pay.kiwify.com.br/Pecj2dK
  - Produto criado (`kind: club`), R$ 19,90, status `active`, **ainda sem PDF anexado**
    (falta revisão humana + aprovar, ver pendências) — se alguém comprar agora cai numa
    área de membros vazia.

## Infraestrutura

- **Vercel:** projeto `resumix` (id `prj_ZTwpxrvz1imk37xWYVQXmuK8oEEe`), time
  `cocozaograndes-projects`. Framework Vite na raiz + função serverless em
  `api/painel.ts` (código real em `sistema/src/server.ts`, reaproveitado via
  `criarListener`). `installCommand` customizado para instalar também
  `sistema/` (`npm install && npm install --prefix sistema`).
  - Existe também um projeto `resumix-painel` separado, criado antes de unificar
    tudo num domínio só — ficou órfão, pode ser apagado quando conveniente.
- **Supabase:** projeto `resumix` (id `jpnwbmbvolrgjujqnxuu`, org "mvp low ticket",
  host `db.jpnwbmbvolrgjujqnxuu.supabase.co`). **Ligado e populado**: `DATABASE_URL`/
  `DIRECT_URL` já configurados na Vercel (apontando pro pooler Supabase) e `pcpe:montar`
  já rodou contra ele — 11 disciplinas, 95 tópicos, 129 questões, plano de 12 semanas.
  Produção já redeployada pra pegar as env vars novas.
- `BLOB_READ_WRITE_TOKEN` também configurado (Vercel Blob), usado só pra transferir o
  PDF gerado durante este trabalho — não é usado pelo app em si.

## Pendências (ordem sugerida)

1. **Revisão humana do conteúdo** no painel (`/painel`) antes de aprovar — nenhum item
   foi aprovado ainda de propósito (trava de segurança do sistema).
2. **Gerar o PDF final** (`cli pdf <apostilaId>`, sem `--rascunho`) só depois de aprovar.
   O template (`sistema/templates/apostila.css`) já foi redesenhado com a identidade
   visual da Resumix (navy/coral/creme/teal, Manrope+DM Sans embutidas) — ver PDF
   rascunho v2 enviado ao usuário nesta sessão.
3. Anexar o PDF final na aula da área de membros Kiwify (hoje só tem o curso de exemplo
   "Construa seu Curso").
4. Legislação estadual de PE ainda incompleta: **LC 137/2008 e LC 317/2015** — o site
   oficial (`legis.alepe.pe.gov.br`) não responde a requisições automatizadas (connection
   reset/timeout), testado tanto do ambiente do agente quanto de um sandbox Vercel sem
   restrição de rede. Precisa alguém abrir no navegador e colar o texto manualmente.
   As outras leis do edital (CE-PE, 6.425/1972, 6.123/1968) já estão no conteúdo.
- Credenciais Kiwify REST (client id/secret) — só usamos o MCP até agora.
- Gerar PDF requer Chromium do Playwright instalado e `CHROMIUM_PATH` apontando pro
  binário certo (varia por ambiente — ver `sistema/src/pipeline/pdf.ts:achaChromium`).

## Divisão de responsabilidades (para não pisar no trabalho um do outro)

- Mudanças em `sistema/**` e em `api/painel.ts` / `vercel.json` (as partes de
  function/rewrite do painel) → frente de backend.
- Mudanças em `index.html`, `main.js`, `content.js`, `styles.css`, `assets/` → frente
  de landing page. Evitar mexer em `data-login`/`data-signup` sem saber se já existe
  rota real de login de **cliente** (isso é outra coisa, não tem nada a ver com
  `/painel`, que é só o painel interno de operação).
