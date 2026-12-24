# Site-Mariana

Site da Mari, manicure: portfólio e pedidos de horário.

Site em HTML, CSS e JavaScript puros, com uma API na Cloudflare (Workers e banco D1). A agenda do site ainda usa os dados de exemplo; a ligação com a API é a próxima etapa.

- `assets/fotos/`: fotos originais enviadas pela Mari (`mari.png` é a da seção "Sobre mim"). Não editar nem substituir.
- `assets/fundo/`: folhagem, foto de [Josefin no Unsplash](https://unsplash.com/pt-br/fotografias/planta-de-folhas-verdes-WS5yjFjycNY).
- `assets/fontes/`: Playball e Figtree (Google Fonts, licença OFL).
- `js/carrossel.js`: `PASSEIO` controla a velocidade e `SUAVIDADE`, o tempo para parar.
- `js/agenda-dados.js`: WhatsApp, horários de atendimento, folgas e horários ocupados. Por enquanto são **exemplos**.
- `js/agenda.js`: calendário, grade de horários e botão "Solicitar horário". O pedido ainda não é enviado para ninguém.

## Rodar no computador

Precisa do Node.js 22.19 ou mais novo. Na primeira vez:

1. `npm install`
2. Copie `.dev.vars.example` para `.dev.vars`
3. `npm run banco:local` cria o banco local
4. `npm run banco:exemplo` coloca serviços e horários **de teste** (apaga os que estiverem no banco local)

Depois, `npm run dev` abre o site em http://localhost:8787 e `npm run teste` roda os testes.

## API

- `servidor/`: a API. `publico.js` é a parte aberta e `painel.js`, a da Mari, que exige login.
- `banco/migracoes/`: estrutura do banco. Depois de publicada, uma migração não se edita: cria-se outra.
- `.assetsignore`: lista o que vai ao ar. Arquivo novo na raiz fica de fora até ser liberado ali.

A cliente só solicita: pedido do site entra como "pendente", e o próprio banco recusa qualquer outra situação, além de horários sobrepostos.

Senhas, tokens e a chave de assinatura do APK nunca entram no repositório.
