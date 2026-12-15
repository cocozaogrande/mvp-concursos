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
  - Produto criado (`kind: club`), R$ 19,90, status `active`, **mas sem PDF/arquivo
    anexado ainda** — se alguém comprar agora cai numa área de membros vazia.

## Infraestrutura

- **Vercel:** projeto `resumix` (id `prj_ZTwpxrvz1imk37xWYVQXmuK8oEEe`), time
  `cocozaograndes-projects`. Framework Vite na raiz + função serverless em
  `api/painel.ts` (código real em `sistema/src/server.ts`, reaproveitado via
  `criarListener`). `installCommand` customizado para instalar também
  `sistema/` (`npm install && npm install --prefix sistema`).
  - Existe também um projeto `resumix-painel` separado, criado antes de unificar
    tudo num domínio só — ficou órfão, pode ser apagado quando conveniente.
- **Supabase:** projeto `resumix` (id `jpnwbmbvolrgjujqnxuu`, org "mvp low ticket",
  host `db.jpnwbmbvolrgjujqnxuu.supabase.co`). Schema aplicado (14 tabelas, RLS
  ligado), mas **0 linhas** — o painel ainda não está escrevendo lá.
- **Banco em produção agora:** PGlite em memória (`PGLITE_DIR=memory://`), ou seja,
  **o painel zera a cada cold start**. Isso é temporário.

## Pendência principal: ligar o Postgres de verdade

Falta configurar `DATABASE_URL` (env var do projeto Vercel `resumix`) apontando para
o Postgres do Supabase (`resumix` → Project Settings → Database → Connection string,
usar a de "Connection pooling", modo `transaction`). Quem tem essa senha é quem criou
o projeto Supabase — não foi gerada por este agente. Depois de configurar:

1. Rodar `pcpe:montar` (em `sistema/`, com `DATABASE_URL` apontando pro Supabase) para
   popular edital + apostila + conteúdo das 11 disciplinas.
2. Confirmar no painel (`/painel`) que os dados aparecem.

## Outras pendências

- Conteúdo da apostila PC-PE 2026 está em **rascunho**, escrito por este agente
  (sem API da Anthropic ligada ainda — `ANTHROPIC_API_KEY` não configurada). Precisa
  de revisão humana antes de aprovar e vender de verdade.
- PDF final só é gerado depois que tudo estiver `aprovado` no painel.
- Legislação estadual de PE ainda incompleta (CE-PE, Leis 6.425/1972, 6.123/1968,
  LC 137/2008, LC 317/2015) — precisa do texto oficial.
- Depois de aprovar o conteúdo: gerar PDF final (sem marca de rascunho) e anexar na
  aula da área de membros Kiwify (hoje ela só tem o curso de exemplo "Construa seu
  Curso").
- Credenciais Kiwify REST (client id/secret) — só usamos o MCP até agora.

## Divisão de responsabilidades (para não pisar no trabalho um do outro)

- Mudanças em `sistema/**` e em `api/painel.ts` / `vercel.json` (as partes de
  function/rewrite do painel) → frente de backend.
- Mudanças em `index.html`, `main.js`, `content.js`, `styles.css`, `assets/` → frente
  de landing page. Evitar mexer em `data-login`/`data-signup` sem saber se já existe
  rota real de login de **cliente** (isso é outra coisa, não tem nada a ver com
  `/painel`, que é só o painel interno de operação).
