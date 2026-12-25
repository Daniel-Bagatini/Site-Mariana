# Como o site funciona

Guia para revisar o projeto depois. Explica as ideias; os detalhes estão comentados em cada arquivo.

## As partes

| Parte | Onde roda | Pasta |
|---|---|---|
| **Site**: o que a cliente vê | No navegador dela | `index.html`, `css/`, `js/` |
| **Painel**: o que a Mari usa | No navegador dela, só com login | `painel/` |
| **API**: confere e responde | Na Cloudflare (Pages) | `servidor/` |
| **Banco**: guarda tudo | Na Cloudflare (D1, que é um SQLite) | `banco/` |

O navegador nunca fala direto com o banco. Tudo passa pela API, porque o que roda no navegador
pode ser alterado por qualquer pessoa. Por isso a tela ajuda, mas quem decide é o servidor.

## Por onde começar a ler

Nesta ordem, cada arquivo usa o que o anterior explicou:

1. `banco/migracoes/`, em ordem de número: o que o site guarda. Dá para entender o projeto inteiro só pelas tabelas.
2. `servidor/index.js`: a lista de endereços da API e qual função atende cada um. É o índice do servidor.
3. `servidor/horarios.js`: as contas de horário livre, sem banco nem tela no meio.
4. `servidor/publico.js` e `servidor/agendamentos.js`: o caminho de um pedido, da chegada até a gravação.
5. `js/agenda.js`: a mesma história vista do navegador da cliente.
   Depois, `js/local.js`: curto, bom para ver como a tela reage à rolagem.
6. `painel/pecas.js`, `painel/calendario.js` e `painel/painel.js`: as telas da Mari.
7. `servidor/financeiro.js` e `painel/resumo.js`: um bom par para ver servidor e tela trabalhando juntos.

Para seguir uma função, procure pelo nome dela no projeto inteiro (no VS Code, `Ctrl+Shift+F`).

### Símbolos que aparecem muito

| Símbolo | Significado | Exemplo |
|---|---|---|
| `a ?? b` | usa `b` se `a` for `null` ou `undefined` | `valor ?? 0` |
| `a ??= b` | só preenche `a` se ainda estiver vazio | `mes ??= primeiroDoMes(hoje())` |
| `a?.b` | se `a` não existir, devolve `undefined` em vez de dar erro | `d?.descricao` |
| `...lista` | espalha os itens de uma lista dentro de outra | `[...folgas, ...clientes]` |
| `...(x && { y })` | só inclui `y` se `x` for verdadeiro | envio do formulário de folga |
| `const { a, b } = obj` | tira `a` e `b` de dentro de um objeto | `const { folgas } = await api(...)` |
| `async` / `await` | espera a resposta (da API, do banco) sem travar a página | `await api("GET", "folgas")` |

## O caminho de um pedido

```mermaid
sequenceDiagram
  participant C as Cliente (navegador)
  participant A as API
  participant B as Banco
  C->>A: GET /api/site
  A-->>C: serviços e último dia aberto
  C->>A: GET /api/horarios?servico=2
  A->>B: expediente, folgas e horários ocupados
  A-->>C: só os horários livres
  C->>A: POST /api/pedidos
  A->>A: confere os dados e o Turnstile
  A->>B: grava como "pendente"
  B-->>A: aceita, ou recusa se o horário já foi ocupado
  A-->>C: "Aguarde a confirmação da Mari"
```

## Situações de um agendamento

```mermaid
stateDiagram-v2
  [*] --> pendente: pedido pelo site
  [*] --> confirmado: lançado pela Mari
  pendente --> confirmado
  pendente --> recusado
  pendente --> cancelado
  confirmado --> cancelado
```

Pendente e confirmado **ocupam** o horário. Recusado e cancelado **liberam** e são definitivos,
porque o horário já pode ter ido para outra pessoa.

## Ideias que valem estudar

### Horas em minutos
No banco, 9h é `540` (9 × 60). Somar uma duração vira uma conta simples: 540 + 90 = 630, ou 10h30.
As funções `validarHora` e `paraHora` convertem de um formato para o outro.

### Quando dois horários se cruzam
Dois períodos se cruzam quando **cada um começa antes de o outro terminar**:

```
inicioA < fimB  e  inicioB < fimA
```

Essa conta aparece em `servidor/horarios.js` (para mostrar os livres) e no gatilho
`horario_sem_sobreposicao` do banco (para garantir). Com `<` em vez de `<=`, um atendimento
que termina às 10h e outro que começa às 10h não se cruzam.

### Por que conferir duas vezes
A API confere se o horário está livre e depois grava. Entre uma coisa e outra, outra cliente pode
gravar primeiro. É a chamada *condição de corrida*. O banco grava um de cada vez, então o gatilho
dele sempre enxerga o pedido anterior. A checagem da API dá a mensagem certa no caso comum;
a do banco é a garantia.

### Gatilhos (triggers)
São regras que o banco executa sozinho a cada gravação. `RAISE(ABORT, 'horario_ocupado')` cancela a
gravação, e `traduzirErroDoBanco` transforma esse código em uma mensagem para a tela.

### Só a Mari confirma
Há três barreiras: a rota pública não lê nenhuma situação enviada; `gravarPedidoDoSite` sempre
grava "pendente"; e o gatilho `pedido_do_site_entra_pendente` recusa qualquer outra coisa.

### Intervalo entre clientes
Cada agendamento guarda `fim_min`, quando o serviço acaba, e `livre_em_min`, quando a próxima pode começar.
A diferença é o intervalo: o dos Ajustes, mais o que a Mari escolher em "Marcar cliente". Todas as contas de
horário livre usam `livre_em_min`, então o intervalo não precisa de nenhuma regra à parte.

### Fuso horário
Os servidores da Cloudflare usam UTC, três horas à frente de São Paulo. Às 22h daqui, lá já é
amanhã. `agoraEmSaoPaulo` resolve isso, e o site usa o "hoje" que vem da API, não o do celular.

### `?` no SQL
Os valores nunca são colados no texto do comando. Vão separados, com `.bind()`. Assim, um nome como
`'; DROP TABLE agendamentos` é só um nome estranho, e não um comando. O ataque que isso evita se
chama *injeção de SQL*.

### `textContent` em vez de `innerHTML`
O mesmo cuidado, na tela: o que veio de uma pessoa entra como texto, nunca como HTML. Isso evita
que um nome contenha um programa (*XSS*).

### Turnstile
O navegador recebe um código da Cloudflare dizendo que ali há uma pessoa. O servidor confirma esse
código com a Cloudflare antes de gravar. Cada código vale uma vez e por 5 minutos; se vencer, o site
pede outro e reenvia sozinho. Se a chave secreta estiver errada, nenhum pedido passa: a cliente vê o aviso
para chamar no WhatsApp, e o motivo aparece em `npx wrangler pages deployment tail`.

### Ganhos, despesas e lucro
`servidor/financeiro.js` faz as contas, e `painel/resumo.js` só mostra. As regras:

- Conta como ganho o atendimento **confirmado que já terminou**. O que ainda vai acontecer aparece como
  "ainda por atender". Pedido sem resposta, recusado ou cancelado não conta.
- O preço do serviço é **copiado** para o agendamento quando ele é marcado. Mudar o preço depois não altera
  o passado, só completa os que estavam sem valor. A Mari pode corrigir o valor de cada atendimento.
- **Ganho por fora** é um serviço que a Mari fez sem passar pela agenda. Fica em uma tabela própria (`ganhos`),
  porque não ocupa horário, e soma nos ganhos e nos trabalhos do mesmo tipo.
- Lucro = ganhos menos despesas. O site aberto mostra o preço de cada serviço, mas nunca ganhos ou despesas.
- **Preço vazio não é preço zero.** Enquanto a Mari não define o preço, o banco guarda `NULL`, e o site mostra
  "Preço a combinar" (`precoPorExtenso`, em `js/agenda.js`). Se gravássemos 0, o painel entenderia que o serviço foi de graça e não
  completaria o valor dos atendimentos quando ela decidisse o preço.
- O preço que a cliente vê não volta no pedido: o servidor busca o valor no banco (`gravar`, em
  `servidor/agendamentos.js`). Assim, ninguém escolhe quanto vai pagar alterando a página.
- Dinheiro é guardado em **centavos**, como número inteiro. Em computador, `0.1 + 0.2` dá
  `0.30000000000000004`; com inteiros, a conta é exata.

### Limite de tentativas
`servidor/limite.js` conta as chamadas de cada endereço de internet: 20 pedidos por hora e 40 chamadas à
entrada do painel a cada 10 minutos. Passou disso, a resposta é "espere um pouco". O banco guarda só um
resumo do endereço, e apaga quando o prazo vence.

### O que vai ao ar
`ferramentas/montar.js` copia para `publicar/` só os arquivos do site e junta o servidor em um arquivo.
Imagens, estilos e scripts são entregues direto pela Cloudflare; o resto passa por `servidor/index.js`.

### Imagens leves
As fotos originais somam 1,6 MB, e o celular ainda precisa abrir cada uma inteira na memória.
`ferramentas/imagens.js` faz cópias em WebP com o dobro do tamanho em que aparecem na tela, o que basta para
continuarem nítidas. Só as cópias vão ao ar.

### Mapa e Street View
A seção "Como chegar" mostra duas páginas do Google dentro da nossa, cada uma em um `<iframe>`. Os endereços
seguem o formato de **Compartilhar > Incorporar um mapa**, no Google Maps, que é gratuito e não usa chave. Uma API
do Google só seria necessária para personalizar o mapa, com cores próprias ou vários marcadores.

O endereço do Street View guarda a cena depois de `pb=`. O Google não documenta esse formato, mas dá para
reconhecer as partes, úteis para um ajuste fino:

| Parte | O que é | Valor no site |
|---|---|---|
| `!1s...` | a foto de 360 graus escolhida | a que fica em frente à casa |
| `!1d` e `!2d` | latitude e longitude da câmera | `-29.7711391` e `-50.046583` |
| `!3f` | para onde ela aponta, em graus (0 é o norte, 90 é o leste) | `35` |
| `!4f` | inclinação para cima | `4` |
| `!5f` | aproximação: maior chega mais perto | `2.3` |

Os dois são pesados, por isso só carregam quando a cliente chega perto:

```mermaid
flowchart LR
  A[Página abre: endereço só em data-src] --> B[Cliente rola a página]
  B --> C{Faltam menos de 400 px?}
  C -->|não| B
  C -->|sim| D[js/local.js copia data-src para src]
  D --> E[Google carrega a casa e o mapa]
```

O botão "Traçar rota" é um link comum: abre o Google Maps com o destino preenchido, sem saber de onde a cliente sai.

### Animações que não pesam
Todas são em CSS e mudam só `transform` e `opacity`, que o celular desenha sem recalcular a página.

- **Esmalte**: a tinta é um `::before` vermelho, escondido fora da unha, que desliza para dentro quando o serviço
  ou a semana é escolhida, ou quando o mouse passa pelos botões "Solicitar horário", "Chamar no WhatsApp" e "Traçar rota". No horário, ela é a `.duracao`, criada por `pintarDuracao` em `js/agenda.js`.
- **Abertura**: `@keyframes cair`, só nas primeiras fotos do carrossel e uma vez. A duração e a espera entre as fotos
  estão na regra logo acima dele, em `css/site.css`.
- **Pedido enviado**: a unha da marca (`.selo`), que se pinta quando essa parte da janela aparece.

Quem desativa as animações no aparelho (`prefers-reduced-motion`) vê tudo já pronto, sem movimento.

## Como o painel fica fechado

Saber o endereço não basta. Há duas portas, e as duas ficam no servidor:

1. **A página** (`servidor/paginas.js`): sem login, qualquer endereço em `/painel` leva à tela de entrada.
   Os arquivos do painel ficam dentro do servidor, e não na pasta pública, para nenhum endereço
   disfarçado chegar a eles.
2. **Os dados** (`exigirMari`, em `servidor/sessao.js`): cada chamada a `/api/painel/...` confere o login
   de novo. Esta é a que importa: mesmo com os arquivos do painel em mãos, não viria dado nenhum.

### Passkey: entrar sem senha

```mermaid
sequenceDiagram
  participant M as Celular da Mari
  participant A as Servidor
  M->>A: quero entrar
  A-->>M: desafio (número sorteado, vale uma vez)
  M->>M: pede a digital e assina o desafio com a chave secreta
  M->>A: assinatura
  A->>A: confere com a chave pública guardada
  A-->>M: cookie da sessão, por 30 dias
```

A chave secreta nunca sai do aparelho (ou da conta Google que a sincroniza). O servidor guarda só a chave
pública, que confere assinaturas mas não as cria. Por isso não há senha para vazar, adivinhar ou digitar em
um site falso: a passkey só funciona no endereço em que foi criada. É também por isso que **trocar o
domínio do site obriga a cadastrar os aparelhos de novo**.

### Convite
Como um aparelho novo prova que é da Mari? Com um código sorteado, que vale uma vez e tem prazo. Sem
convite, o servidor nem começa o cadastro.

### Sessão e cookie
Depois da passkey, o navegador guarda um código em um cookie. `HttpOnly` impede scripts de lerem;
`Secure` exige HTTPS; `SameSite` e a conferência de origem impedem outro site de agir em nome da Mari
(*CSRF*). O banco guarda só o resumo (*hash*) do código.

### Celular perdido
Em Ajustes > Aparelhos com acesso, remover o aparelho apaga a chave e derruba a sessão na hora.

## Como o painel desenha a tela

Cada aba é uma função que busca os dados e **devolve uma lista de elementos**; `abrirAba`, no fim de
`painel/painel.js`, põe essa lista na tela. Depois de salvar algo, o painel refaz a aba inteira com dados
novos do servidor.

```mermaid
flowchart LR
  T[Toque da Mari] --> A[Função da aba]
  A -->|GET| S[servidor/]
  S --> B[(Banco)]
  S -->|dados em JSON| A
  A -->|elementos| E[abrirAba põe na tela]
  F[Salvar em uma janela] -->|POST, PUT ou DELETE| S
  F --> E
```

`GET` lê, `POST` cria, `PUT` altera e `DELETE` apaga. A lista completa está em `servidor/index.js`.

## Onde mexer

| Quero mudar | Arquivo |
|---|---|
| Cores e fontes, do site e do painel | `css/base.css` |
| Tamanhos, layout e animações do site | `css/site.css` |
| Tamanho e qualidade das fotos, e prévia do WhatsApp | `ferramentas/imagens.js` |
| Comportamento da agenda | `js/agenda.js` |
| Preço de cada serviço | no painel, em Ajustes > Serviços |
| Endereço, mapa e ângulo do Street View | seção `localizacao`, no `index.html` |
| Quando o mapa começa a carregar | `PERTO`, em `js/local.js` |
| Regra de quais horários aparecem | `servidor/horarios.js` |
| Telas do painel | `painel/painel.js` e `painel/painel.css` |
| Calendário das abas Agenda e Resumo | `painel/calendario.js` |
| Aba Resumo (ganhos e despesas) | `painel/resumo.js` |
| Botões, formulários, datas e dinheiro do painel | `painel/pecas.js` |
| O que conta como ganho | `servidor/financeiro.js` |
| Mensagens prontas do WhatsApp | `MENSAGENS`, em `painel/painel.js` |
| Login e aparelhos | `servidor/acesso.js` |
| O que é aceito em cada campo | `servidor/validacao.js` |
| Endereços da API | `servidor/index.js` |
| Limite de tentativas | os números em `servidor/index.js` e `servidor/publico.js` |
| O que vai ao ar | `ferramentas/montar.js` |
| Tabelas e gatilhos | nova migração em `banco/migracoes/` |
| Serviços e expediente iniciais | `banco/dados-iniciais.sql` |

Depois de mudar algo, rode `npm run teste`. Os testes também servem de estudo: cada um descreve uma
regra em português e mostra como ela é usada.
