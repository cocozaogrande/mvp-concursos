# Identidade e plano da landing

## Posicionamento

**PC-PE na Mira** é um nome provisório e pode ser trocado em `content.js`. A proposta organiza a preparação em uma sequência simples: entender, praticar e revisar. A landing foi escrita para Agente e Escrivão da PC-PE, com a data de prova informada pelo solicitante: 07/03/2027. Delegado exige uma oferta separada por ter outra prova.

## Identidade visual

| Papel | Cor | Uso |
| --- | --- | --- |
| Azul profundo | `#10283B` | Marca, títulos, fundo de conversão |
| Creme | `#FAF7F0` | Fundo principal, sensação de papel |
| Coral | `#F17952` | CTA, destaque verbal, detalhes |
| Verde suave | `#7CA9A4` | Apoio visual, etapas e ícones |
| Cinza azulado | `#5A6A70` | Texto secundário |

Títulos: **Manrope**, com peso alto e espaçamento compacto. Corpo: **DM Sans**. A direção visual mistura uma diagramação editorial limpa, bordas discretas, papel e grafismos simples. As duas imagens foram geradas em PNG e disponibilizadas também em WebP para uso na página.

## Jornada de conversão

1. **Hero:** promessa clara, identificação do edital, data da prova, CTA para compra e CTA para explorar.
2. **Faixa contínua:** repete os benefícios curtos sem ocupar espaço de leitura.
3. **Problema e benefícios:** transforma a dor de estudar material genérico em vantagens concretas.
4. **Como funciona:** três passos conectados, da compra ao estudo.
5. **Material:** capa ilustrativa, benefícios, dados quantitativos e lista de disciplinas quando confirmados.
6. **Exemplo interativo:** alternância entre explicação direta e passo a passo, explicitamente ilustrativa.
7. **Contexto e confiança:** público, nível, data e espaço de apresentação da autoria. Sem depoimentos inventados.
8. **Comparação:** mostra o ganho de organização e foco.
9. **Oferta:** preço informado, garantia e CTA principal.
10. **FAQ e rodapé:** respostas essenciais, independência em relação à banca e links institucionais.

## Movimento e acessibilidade

O título entra palavra por palavra. Cards e blocos aparecem conforme a rolagem; há barra de progresso, faixa contínua, detalhes flutuantes, hover leve, contador e acordeão. A versão mobile empilha as seções e usa menu recolhível. `prefers-reduced-motion` desativa as animações; navegação por teclado, link para pular conteúdo, rótulos e hierarquia semântica estão implementados.

## Dados e integração pendentes

- Conferir dados do concurso com o edital oficial antes da publicação.
- Preencher páginas, questões, disciplinas e bônus reais em `content.js`.
- Informar autor e credenciais reais, evitando prova social fictícia.
- Configurar checkout na Kiwify e os canais de entrega.
- Confirmar as rotas de acesso e cadastro do sistema do Claude. Estão configuradas como `/app/login` e `/app/cadastro`.
- Adicionar contato, política de privacidade e termos antes das vendas.

A landing reside na raiz da branch `feat/landing-page`. Os arquivos existentes do Claude estão em `sistema/` em uma branch distinta. A integração deve preservar as duas áreas.
