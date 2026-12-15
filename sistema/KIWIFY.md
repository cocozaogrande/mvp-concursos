# Integração Kiwify

## O que a conta permite (verificado, somente leitura)
Loja conectada com permissões de Produtos, Área de membros, Vendas, Apps/Webhooks. Ferramentas disponíveis: `product_create` (kinds: digital, club, ...), `offer_create`, `product_update`, `lesson_attachment_upload` (anexar arquivo a aula), `webhook_create`.

## Como o PDF é entregue
O tipo `digital` da Kiwify **não hospeda arquivo** (é "área de membros externa"). Para entregar o PDF dentro da própria Kiwify usamos `kind: club`:
1. `product_create` {kind:'club', name, price:19.90, currency:'BRL', description≤500} → devolve `product_id`, `club_id`, `checkout_url`
2. criar curso → módulo → aula (`course_outline_create`/`module_create`/`lesson_create`)
3. `lesson_attachment_upload` (size+mime) → PUT do PDF no `upload.put_url` → `lesson_update add_files`
4. `npm run cli -- publicado <apostilaId> <productId> <checkoutUrl>` registra no banco (apostila→publicada, edital→publicado)

`npm run cli -- pacote <apostilaId>` gera `storage/pacotes/pacote-N.json` com tudo isso pronto e **recusa** apostila sem PDF final aprovado ou sem anúncios.

## "De R$ 79 por R$ 19,90"
A Kiwify cobra o preço do produto (R$ 19,90). O "de R$ 79" é âncora exibida na página de vendas/anúncio (não há campo de preço-riscado nas ferramentas). `offer_create` serve para ofertas alternativas (ex.: cupom/combos), não para o riscado.

## Execução
- Hoje: executada por mim (assistente) via ferramentas MCP da Kiwify, **só mediante sua confirmação por produto** (cria produto real, com checkout público).
- Automação 100% no servidor (sem assistente) precisa de credenciais OAuth da API pública Kiwify (`KIWIFY_CLIENT_ID/SECRET`, account id). Não implementei chamadas REST sem poder validá-las contra a conta — evitar endpoint "de memória" numa integração de pagamento.
- Recomendado: `webhook_create` (compra_aprovada, compra_reembolsada, chargeback) para um endpoint HTTPS futuro de vendas por apostila.
