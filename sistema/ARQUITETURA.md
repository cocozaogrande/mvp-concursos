# Sistema de apostilas — arquitetura

> Tudo vive em `sistema/` (package.json próprio). A landing page (GPT) fica fora desta pasta; **não há arquivos compartilhados na raiz**, então não há conflito de merge.

## Decisões de stack
| Item | Escolha | Por quê |
|---|---|---|
| Linguagem | Node.js + TypeScript | SDK oficial da Anthropic com saída estruturada (zod), Playwright/Chromium para PDF e SDK/HTTP da Kiwify no mesmo runtime; um só deploy |
| Banco | Postgres (Supabase em produção; PGlite embutido em dev/teste) | mesmo SQL nos dois; testes rodam sem credenciais |
| PDF | HTML/CSS → Chromium (Playwright) | layout de apostila com CSS comum; cabeçalho/rodapé/numeração nativos |
| LLM | Claude via `messages.stream` + `output_config.format` (JSON validado por zod) | JSON garantido; streaming evita timeout em saídas longas |
| Fila/agenda | cron externo (GitHub Actions / Supabase pg_cron / Vercel Cron) chamando `radar:varrer`; produção é CLI/idempotente | volume é baixo (dezenas de editais/mês); fila dedicada seria excesso |
| Dashboard | HTML servido pelo próprio backend (etapa 4) | só operação interna |

## Componentes (pipeline)
```
 Radar ──► editais (novo) ──[você seleciona]──► Extração (Claude lê o PDF do edital)
                                                   │ disciplinas/tópicos por cargo
                                                   ▼
   Geração: resumos (1 chamada/disciplina) + questões (lotes de 10) + plano (determinístico, sem LLM)
                                                   │ rascunho → revisado → aprovado
                                                   ▼
   PDF (Chromium) ──► Copy do anúncio (3 variações) ──► Kiwify (produto + oferta + arquivo) ──► Dashboard
   Toda chamada ao Claude grava em geracoes_log: prompt, tokens, custo, duração, erro.
```
Idempotência: reexecutar `gerar` só cria o que falta (retoma após falha).

## Trava de qualidade
- **Sem `ANTHROPIC_API_KEY` o sistema roda em modo MOCK** (conteúdo fictício, custo 0) — serve para testar o encanamento. Itens mock ficam marcados `origem='mock'` e **o PDF final recusa-se a ser montado**; só `--rascunho` (com marca d'água de texto na capa).
- PDF final exige tudo `aprovado` (revisão humana). Conteúdo jurídico gerado por LLM pode errar artigo/súmula; os prompts proíbem citar número incerto, mas a revisão é obrigatória.

## Modo agente (sem API)
Enquanto não há `ANTHROPIC_API_KEY`, o conteúdo pode ser **redigido por um agente em sessão** e importado — mesmo destino da geração via API, custo 0:
- Arquivos JSON por disciplina em `conteudo/<concurso>/NN-nome.json` (`disciplina`, `ordem`, `cargos[]`, `topicos[{titulo,resumo}]`, `questoes[{topico,enunciado,alternativas[5],gabarito,comentario,dificuldade}]`). Arquivos com o mesmo prefixo `NN` (ex.: `04a-`, `04b-`) são mesclados na mesma disciplina.
- Convenção de redação: alternativa correta sempre na 1ª posição e comentário sem citar letras; depois `npx tsx scripts/balancear-gabaritos.ts conteudo/<concurso>/*.json` redistribui as posições (idempotente) e ajusta o gabarito.
- `cli conteudo:importar <apostilaId> arquivos...` valida (schema + regras: tópico existente, alternativas distintas, enunciado repetido, gabarito concentrado) e grava com `origem='agente'`, `status='rascunho'`, registrando em `geracoes_log` (modelo `agente-sessao`). Reimportar **substitui** a disciplina (idempotente). `conteudo:pendencias` mostra o que falta.
- Esse conteúdo **não é aprovado**: `pdf --rascunho` funciona; o PDF final exige revisão humana e `aprovar`.
- Formato de prova do PC-PE: **múltipla escolha, 5 alternativas (A–E)** (item 8.2 do edital), não Certo/Errado.
- Quando houver chave de API: modelos padrão de extração/geração = `claude-sonnet-5-5` (subir para `claude-opus-5-5` só se a qualidade não bastar: `MODEL_GERACAO` / `MODEL_EXTRACAO`).

## Schema
`db/migrations/001_init.sql` — editais · cargos · disciplinas · cargo_disciplinas · topicos · apostilas · resumos · questoes · plano_estudos · geracoes_log · anuncios · produtos_kiwify · fontes.
Uma **apostila** = edital + conjunto de cargos que compartilham matéria (PC-PE: Agente/Escrivão/Delegado → uma apostila ou duas, à sua escolha).

## Estado
- [x] Etapa 1: extração → geração → plano → PDF (testado em mock; **falta teste com API real**)
- [x] Etapa 2: radar — `radar:url` (URL manual), `radar:fonte` + `radar:varrer` (varredura), download seguro do PDF do edital
- [x] Etapa 3: copy — template fixo (A) + 2 variações validadas (B/C); variante inválida cai no template
- [x] Etapa 4: pacote Kiwify + registro; dashboard (`npm run serve`) com funil, status, revisão/edição, custos, links
- [x] Segurança: ver `SEGURANCA.md` · Kiwify: ver `KIWIFY.md`
- [x] Primeira apostila PC-PE (Agente + Escrivão): 11 disciplinas redigidas pelo agente, importadas e com PDF rascunho (ver "Modo agente"); **pendente revisão humana**
- [ ] Pendências: teste com API real; texto oficial da legislação estadual (CE-PE, Leis 6.425/1972 e 6.123/1968, LC 137/2008, LC 317/2015); ampliar banco de questões (~10–13/disciplina hoje); REST Kiwify (precisa credenciais); agendar `radar:varrer`

## Comandos
`npm run cli -- <cmd>` (ver `npm run cli`) · `DASHBOARD_TOKEN=... npm run serve` · `npm test` · `npm run typecheck`
