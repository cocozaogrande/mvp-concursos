# Segurança — o que foi feito e o que falta

## Implementado (com testes em `test/`)
| Risco | Controle |
|---|---|
| SSRF (radar baixa URLs de terceiros) | `fetchSeguro`: só http/https, portas 80/443, sem credenciais na URL, DNS resolvido e IPs internos/metadata bloqueados (inclui IPv4-mapped IPv6 — um teste pegou um bypass real), redirects revalidados (máx. 4), limite de tamanho/tempo, content-type restrito |
| Arquivo malicioso | PDF só é aceito com assinatura `%PDF-`; nome do arquivo gerado por nós (sem path traversal); `/pdf/:id` usa caminho do banco |
| Prompt injection (editais/sites são texto hostil) | conteúdo externo delimitado e marcado como dado; saída do LLM forçada a JSON/zod; LLM não tem ferramentas nem acesso a rede; efeitos só via campos validados |
| XSS / SSRF via conteúdo gerado | markdown → HTML **sanitizado** (allowlist) e PDF renderizado com **JavaScript desligado e rede bloqueada**; dashboard escapa toda saída |
| Acesso ao painel | `DASHBOARD_TOKEN` (≥16 chars, comparação em tempo constante), cookie `HttpOnly; SameSite=Strict; Secure`, sessão 8h, rate-limit de tentativas, CSRF (token + checagem de Origin), bind em 127.0.0.1 por padrão |
| Headers | CSP restritiva, X-Frame-Options DENY, nosniff, no-store, no-referrer |
| Vazamento | erros 500 sem stack; segredos (`sk-ant-…`, senhas em URL do Postgres) redigidos de logs; `.env` no .gitignore |
| Banco (Supabase) | migração `002_rls.sql` liga RLS em todas as tabelas sem políticas → a chave `anon` pública não lê nada; SQL 100% parametrizado |
| Supply chain | versões travadas + lockfile; `npm audit` = 0 vulnerabilidades (zod 3→4 por causa de CVE de DoS) |
| Conteúdo vendido | PDF final bloqueia conteúdo mock/não aprovado; anúncio só sai com fatos validados e sem promessas ("aprovação garantida", "oficial") |

## Antes de expor na internet
1. Rodar atrás de proxy HTTPS (Caddy/nginx/Vercel) — o cookie é `Secure`. Nunca `HOST=0.0.0.0` sem TLS.
2. Guardar `ANTHROPIC_API_KEY`, `DATABASE_URL` só em variáveis de ambiente do host (nunca no repo). Usar usuário de banco com menos privilégio que `postgres` para o app.
3. Definir limite de gasto mensal no console da Anthropic (o painel mostra custo, mas não bloqueia).
4. Rotacionar `DASHBOARD_TOKEN` se alguém sem acesso o viu.
5. Rate-limit é em memória (1 instância). Com várias instâncias, mover para Redis/WAF.
6. Sem 2FA/usuários múltiplos: o painel é de 1 operador. Para equipe, trocar por Supabase Auth.

## Fora de escopo / limitações
Não há varredura de malware no PDF de edital baixado (é só renderizado pelo Anthropic como documento, nunca executado localmente). LGPD: o sistema não guarda dados de compradores (ficam na Kiwify).
