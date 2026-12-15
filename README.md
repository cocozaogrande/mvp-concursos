# PC-PE na Mira — landing page

Landing page estática e responsiva para o material de preparação PC-PE 2026, com foco em Agente e Escrivão. A identidade usa azul profundo (`#10283B`), creme (`#FAF7F0`), coral (`#F17952`) e verde suave (`#7CA9A4`), com Manrope para títulos e DM Sans para corpo.

## Executar

Execute `npm install` e depois `npm run dev` na raiz do repositório. O Vite serve a landing na porta 3000. Use `npm run build` para gerar os arquivos estáticos em `dist/`.

## Antes de abrir vendas

Edite [`content.js`](content.js): escolha o nome definitivo em `brand` e inclua `checkoutUrl`, número de páginas e questões, disciplinas extraídas do edital, bônus reais, dados de autoria, contato e links legais. O botão de compra apresenta um aviso enquanto `checkoutUrl` estiver vazio. Os links de acesso e cadastro apontam para `/app/login` e `/app/cadastro`; ajuste os dois caminhos em `content.js` para as rotas efetivas do sistema.

Os dados do concurso foram fornecidos pelo solicitante e devem ser conferidos com o edital oficial antes da publicação. A oferta está segmentada para Agente e Escrivão; Delegado tem outra data de prova e requer material próprio. As imagens PNG geradas estão em `assets/`, com versões WebP para entrega mais leve no navegador.

## Estrutura

`index.html` contém as seções, `styles.css` cuida do layout e movimento, `main.js` aplica o conteúdo e as interações, `content.js` centraliza os dados. Não há dependências de build nem alterações na página de sistema.
