# Site-Mariana

Site da Mari, manicure: portfólio e pedidos de horário.

Site em HTML, CSS e JavaScript puros, com uma API na Cloudflare (Pages e banco D1).

- `assets/fotos/`: fotos originais enviadas pela Mari (`mari.png` é a da seção "Sobre mim"). Não editar nem substituir.
- `assets/fundo/`: folhagem, foto de [Josefin no Unsplash](https://unsplash.com/pt-br/fotografias/planta-de-folhas-verdes-WS5yjFjycNY).
- `assets/fontes/`: Playball e Figtree (Google Fonts, licença OFL).
- `js/carrossel.js`: `PASSEIO` controla a velocidade e `SUAVIDADE`, o tempo para parar.
- `js/agenda.js`: seletor de serviço, calendário, grade de horários e envio do pedido. Serviços e horários vêm da API, então a agenda não funciona abrindo o `index.html` direto.

Para entender ou revisar o funcionamento, comece por [docs/como-funciona.md](docs/como-funciona.md). Para colocar no ar, siga [docs/publicacao.md](docs/publicacao.md).

## Rodar no computador

Precisa do Node.js 22.19 ou mais novo. Na primeira vez:

1. `npm install`
2. Copie `.dev.vars.example` para `.dev.vars`
3. `npm run banco:local` cria o banco local
4. `npm run banco:dados` coloca os serviços e o expediente iniciais (apaga os que estiverem no banco local)

Depois, `npm run dev` abre o site em http://localhost:8787 e `npm run teste` roda os testes.

## Painel da Mari

Fica em `/painel`, sem link no site. Só entra um aparelho cadastrado, com digital, rosto ou bloqueio de tela. Para cadastrar o primeiro:

1. Com o `npm run dev` ligado, rode `npm run convite` em outro terminal
2. Abra no Chrome o link que aparecer. Ele vale uma vez, por 24 horas

Quem abrir o link ganha acesso ao painel: não o publique. Os próximos aparelhos podem ser cadastrados em Ajustes > Aparelhos com acesso. Se a Mari perder todos, `npm run convite -- --remover-acessos` tira o acesso antigo e cria um convite novo.

## API

- `servidor/`: a API. `publico.js` é a parte aberta; `painel.js`, a da Mari, que exige login; `acesso.js` e `sessao.js`, o login; `paginas.js` protege as páginas do painel; `financeiro.js` soma ganhos e despesas; `limite.js` segura quem tenta demais.
- `painel/`: as telas do painel.
- `banco/migracoes/`: estrutura do banco. Depois de publicada, uma migração não se edita: cria-se outra.
- `ferramentas/montar.js`: monta a pasta `publicar/`, que é o que vai ao ar. Arquivo novo na raiz ou no painel fica de fora até ser liberado ali. Não edite `publicar/`: ela é refeita a cada vez.

A cliente só solicita: pedido do site entra como "pendente", e o próprio banco recusa qualquer outra situação, além de horários sobrepostos.

Senhas, tokens e a chave de assinatura do APK nunca entram no repositório.
