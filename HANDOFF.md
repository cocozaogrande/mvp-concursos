# Handoff — Resumix (PC-PE 2026)

Atualizado em 2026-12-18. Este arquivo documenta o estado atual do projeto para
quem (pessoa ou outro agente) pegar o trabalho a partir daqui.

**Branch de trabalho: `claude/confident-ptolemy-05e4lo`.** Só fazer push aqui
sem permissão explícita do dono.

⚠️ **Nunca usar a API da Anthropic/Claude neste projeto** (`ANTHROPIC_API_KEY`).
O dono recusou isso explicitamente, várias vezes. O provedor de IA é o
**Gemini** (`GEMINI_API_KEY`), e mesmo assim hoje ele não está em uso em
runtime (ver seção "IA" abaixo) — todo o conteúdo em produção foi escrito à
mão, sem custo de API.

## Visão geral: duas frentes, um domínio

- **Landing page** (raiz do repo: `index.html`, `main.js`, `content.js`,
  `styles.css`, `assets/`) — site de vendas.
- **Backend/operação** (`sistema/`) — pipeline de produção das apostilas +
  painel interno (`/painel`) + área do aluno (`/estudar`).

Tudo publicado junto no **mesmo projeto Vercel** (`resumix`): landing na raiz,
painel em `/painel`, área do aluno em `/estudar`.

## URLs

- **Site (landing):** https://resumix-pcpe.vercel.app/
- **Painel interno (operação):** https://resumix-pcpe.vercel.app/painel
  - Login por token, env var `DASHBOARD_TOKEN` no Vercel (não repetido aqui
    por ser segredo). Controla edição/aprovação de conteúdo. Não divulgar.
- **Área do aluno:** https://resumix-pcpe.vercel.app/estudar
  - Login só com o e-mail usado na compra (sem senha), liberado automaticamente
    quando a Kiwify confirma a venda. Mostra: dashboard com as 11 disciplinas +
    plano de estudos, teoria + questões por disciplina, e uma página de
    **dúvidas frequentes** (lista estática de perguntas/respostas com busca
    no cliente — **não é IA, não é quiz**: já tentamos as duas coisas e o
    dono pediu pra tirar).
  - **Login fictício de demonstração, acesso total, sem precisar comprar:**
    `dono@resumix.com` (criado via migração `006_acesso_demo.sql`, permanente).
- **Checkout Kiwify:** https://pay.kiwify.com.br/Pecj2dK
  - Produto `kind: club`, R$ 19,90 (de R$ 79,00), status `active`.
  - `product_id`: `3f080520-f848-11f1-9315-d17310a1fefc`.
  - **Depois do pagamento aprovado (cartão/Pix), o comprador é redirecionado
    automaticamente para `/estudar`** (`approved_url` configurado via
    `product_update`). A área de membros nativa da Kiwify (`club_id
    2116ce4f-7027-4e51-9060-087bbe9056d9`) não é mais o canal de entrega —
    ficou órfã/sem uso real, pode ser ignorada ou excluída.

## Infraestrutura

- **Vercel:** projeto `resumix` (id `prj_ZTwpxrvz1imk37xWYVQXmuK8oEEe`), time
  `cocozaograndes-projects` (id `team_EAFMt6sd8rfi4GRHk5deAC0F`).
  - **⚠️ A produção do Vercel está configurada para seguir o branch git
    `claude/happy-fermi-9d5ybx`, não o `claude/confident-ptolemy-05e4lo`.**
    Como só temos permissão de push no `confident-ptolemy`, o deploy pra
    produção é feito com `mcp__Vercel__create_deployment`, passando
    `gitSource: {type: github, org: cocozaogrande, repo: mvp-concursos, ref:
    claude/confident-ptolemy-05e4lo}` e `target: production` — **nunca**
    esperar que `git push` sozinho dispare o deploy certo.
  - Funções serverless: `api/painel.ts` (código em `sistema/src/server.ts`),
    `api/aluno.ts` (código em `sistema/src/aluno.ts`), `api/kiwify-webhook.ts`.
  - Existe também um projeto `resumix-painel` órfão, de antes de unificar tudo
    num domínio só — pode ser apagado quando conveniente.
- **Supabase:** projeto `resumix` (id `jpnwbmbvolrgjujqnxuu`, host
  `db.jpnwbmbvolrgjujqnxuu.supabase.co`). `DATABASE_URL` configurada no Vercel
  (production/preview/development), apontando pro pooler de transação.
  **Banco real, não é mais PGlite em memória.**
  - **⚠️ Esta sandbox não consegue conectar direto no Postgres (porta 6543)
    mesmo com o host liberado** — o proxy da rede só lida com HTTP(S), não TCP
    cru. Pra mexer no banco a partir de uma sessão de agente: adicionar um
    endpoint admin temporário e protegido por token na função já publicada no
    Vercel (`server.ts`), chamar via `curl` (host `resumix-pcpe.vercel.app` é
    liberado), depois **remover o endpoint e fazer novo deploy**. Não deixar
    endpoint temporário em produção.
  - Apostila id 1 (PC-PE 2026, Agente/Escrivão) populada: 11 disciplinas,
    129 questões, resumos de todos os tópicos, plano de estudos de 12 semanas.
    **Conteúdo escrito à mão (zero custo de IA)**, não é rascunho de IA.
  - Legislação Estadual (PE): conferido e está **completo** (CE-PE, Lei
    6.425/1972, 6.123/1968, LC 137/2008 e 317/2015), só organizado em menos
    tópicos (4) que outras disciplinas — não é uma pendência real.

## IA (Gemini) — infraestrutura pronta, mas não em uso

- `GEMINI_API_KEY` configurada no Vercel e testada com sucesso
  (`sistema/src/llm.ts`, `chamarGemini()` com `responseSchema` via
  `z.toJSONSchema`, retry em 429/503).
- **Quota grátis: 20 requisições/dia** — esgota rápido. Por isso o conteúdo
  de produção foi restaurado a partir dos JSONs escritos à mão em
  `sistema/conteudo/pcpe-2026/`, não gerado por IA.
- O dono já recusou duas ideias de IA em runtime: (1) um assistente de chat
  livre pro aluno, (2) depois um quiz interativo também foi descartado em
  favor da lista estática de dúvidas frequentes. **Não reintroduzir nenhuma
  IA voltada ao aluno sem pedido explícito** — e, se pedir, lembrar que o
  limite de 20 req/dia inviabiliza uso real sem habilitar billing no Google
  AI Studio (o dono só pode fazer isso ele mesmo, exige login dele).

## Kiwify

- Webhook já criado e testado de ponta a ponta: `integration_id
  20c1f541-13ea-47e2-9f2f-6bb605304ccf`, eventos `compra_aprovada`,
  `compra_reembolsada`, `chargeback`, apontando pra
  `https://resumix-pcpe.vercel.app/api/kiwify-webhook`. Testado com
  `webhook_test` (evento real, comprador fake "John Doe") e confirmado: a
  venda caiu em `vendas_kiwify` e o login em `/estudar` funcionou.
- `KIWIFY_WEBHOOK_TOKEN` configurado no Vercel (assinatura HMAC-SHA1 do
  corpo cru — ver `sistema/src/kiwify/webhook.ts`).
- Formato exato do payload real **ainda não confirmado contra uma venda de
  verdade** (só contra o evento de teste da Kiwify) — os campos extraídos em
  `registrarVenda()` são "melhor esforço", testar com uma compra real pequena
  antes de divulgar amplamente.
- **Acesso é revogado em reembolso/chargeback** (corrigido em 2026-12-18 —
  antes um estorno não tirava o acesso do aluno, ficava liberado pra sempre).
- Credenciais REST da Kiwify (client id/secret) não foram configuradas — só
  usamos o conector MCP até agora, e ele dá conta de tudo que precisamos.

## Pendências reais (precisam de decisão/input do dono, não dá pra eu inventar)

1. **Termos de uso e Política de privacidade** — hoje os links no site mostram
   "será publicado antes da abertura das vendas" (placeholder). Exigência
   legal (LGPD, CDC) pra vender de verdade, possivelmente também exigida pela
   Kiwify. Preciso de um rascunho aprovado pelo dono ou autorização pra eu
   redigir um genérico pra revisão dele.
2. **E-mail de contato/suporte** — vazio em `content.js` (`contatoEmail`) e no
   produto Kiwify (`support_email: null`). Sem isso não tem canal pra
   reembolso/dúvida de quem comprar.
3. **Data da prova** (`content.js`: `dataProva: '2027-03-07'`) — preciso
   confirmar se é a data oficial do edital ou um valor estimado/placeholder.
   Isso alimenta o countdown da landing e o plano de estudos.
4. **Link de "login" na landing** (`content.js`: `loginUrl`, hoje vazio, por
   isso o link fica escondido) — agora que `/estudar` existe de verdade, dá
   pra apontar pra lá (`https://resumix-pcpe.vercel.app/estudar`) e mostrar o
   link "Já comprei" pro visitante recorrente.
5. **Testar uma compra real pequena** (Pix ou cartão de R$ 19,90) de ponta a
   ponta — até agora só testamos com o evento simulado da Kiwify
   (`webhook_test`), nunca com dinheiro de verdade passando pelo fluxo todo.

## Coisas concluídas nesta sessão (2026-12-17/18), pra não refazer

- DATABASE_URL real conectado e populado (apostila completa).
- Markdown renderizado no painel (antes mostrava `##`/`**` cru).
- Área do aluno (`/estudar`) criada do zero: login, dashboard, disciplina
  (teoria+questões), dúvidas frequentes.
- Redirect pós-compra da Kiwify configurado pra `/estudar`.
- Webhook de venda testado de ponta a ponta.
- Login de demonstração `dono@resumix.com` com acesso total.
- Corrigidos: links do topo de `/estudar` sem o prefixo `/estudar` (404),
  letra duplicada nas alternativas das questões, plano de estudos mostrando
  texto genérico em vez do detalhe real por semana, acesso não revogado em
  reembolso/chargeback.

## Divisão de responsabilidades (pra não pisar no trabalho um do outro)

- Mudanças em `sistema/**`, `api/painel.ts`, `api/aluno.ts`, `api/kiwify-webhook.ts`
  e `vercel.json` (rewrites/functions) → frente de backend.
- Mudanças em `index.html`, `main.js`, `content.js`, `styles.css`, `assets/`
  → frente de landing page. `loginUrl`/`cadastroUrl` em `content.js` agora
  têm pra onde apontar de verdade (`/estudar`) — não precisa mais esconder.
