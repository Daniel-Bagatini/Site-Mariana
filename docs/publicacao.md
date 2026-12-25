# Publicar o site

Passo a passo para colocar o site no ar no Cloudflare Pages, plano gratuito. Os outros projetos da conta não são alterados.

O projeto se chama `nasmaosdamari` e fica em https://nasmaosdamari.pages.dev. Rode os comandos na pasta do projeto.

Situação em 25/12/2026: site no ar, passos 1 a 8 feitos. Falta convidar a Mari (passo 9).

## Primeira vez

1. **Entrar na conta.** O comando abre o navegador para você autorizar:
   ```powershell
   npx wrangler login
   ```
2. **Criar o projeto.** Confira o endereço que aparecer: se o nome já tiver dono, a Cloudflare acrescenta letras.
   ```powershell
   npx wrangler pages project create nasmaosdamari --production-branch main
   ```
3. **Criar o banco** e copiar o `database_id` que aparecer:
   ```powershell
   npx wrangler d1 create site-mariana
   ```
4. **Criar a proteção contra robôs.** No site da Cloudflare: Turnstile > adicionar widget > domínio `nasmaosdamari.pages.dev` > modo "Managed". Aparecem duas chaves: a do site é pública; a secreta não pode ir para o repositório nem para conversas.
5. **Preencher o `wrangler.jsonc`** com o `database_id` e as informações públicas:
   ```jsonc
   "vars": { "ENDERECO": "nasmaosdamari.pages.dev", "TURNSTILE_CHAVE_DO_SITE": "a chave do site" },
   ```
   O banco local muda junto com o `database_id`: rode de novo `npm run banco:local`, `npm run banco:dados` e `npm run convite`.
6. **Guardar a chave secreta.** O comando busca a chave do widget, confere e guarda no projeto, sem ninguém precisar colar. Vale a partir da próxima publicação:
   ```powershell
   npm run turnstile
   ```
7. **Preparar o banco publicado.** O segundo comando é só desta vez: ele troca os serviços e o expediente pelos iniciais.
   ```powershell
   npx wrangler d1 migrations apply site-mariana --remote
   ```
   ```powershell
   npx wrangler d1 execute site-mariana --remote --file banco/dados-iniciais.sql
   ```
8. **Publicar:**
   ```powershell
   npm run publicar
   ```
9. **Convidar a Mari.** O link vale uma vez, por 24 horas. Quem abrir primeiro ganha acesso ao painel:
   ```powershell
   npm run convite -- --site https://nasmaosdamari.pages.dev
   ```

## Próximas vezes

1. `npm run teste`
2. Se houver migração nova: `npx wrangler d1 migrations apply site-mariana --remote`
3. `npm run publicar`

## Se nenhum pedido passar

O aviso "O envio de pedidos está com um problema agora" costuma ser a chave secreta errada. Rode `npm run turnstile` e depois `npm run publicar`. Para ver o motivo de cada recusa enquanto alguém tenta: `npx wrangler pages deployment tail`.

## Trocar para um domínio próprio

1. Adicionar o domínio ao projeto, no site da Cloudflare, e ao widget do Turnstile.
2. Trocar `ENDERECO` no `wrangler.jsonc` e o endereço nas linhas `og:` do `index.html`, e publicar. O endereço antigo passa a levar ao novo.
3. Rodar `npm run convite -- --site https://DOMINIO --remover-acessos` e cadastrar os aparelhos de novo: a passkey só funciona no endereço em que foi criada.
