# Como o site funciona

Guia para revisar o projeto depois. Explica as ideias; os detalhes estão comentados em cada arquivo.

## As três partes

| Parte | Onde roda | Pasta |
|---|---|---|
| **Site**: o que a cliente vê | No navegador dela | `index.html`, `css/`, `js/` |
| **API**: confere e responde | Na Cloudflare (Workers) | `servidor/` |
| **Banco**: guarda tudo | Na Cloudflare (D1, que é um SQLite) | `banco/` |

O navegador nunca fala direto com o banco. Tudo passa pela API, porque o que roda no navegador
pode ser alterado por qualquer pessoa. Por isso a tela ajuda, mas quem decide é o servidor.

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
código com a Cloudflare antes de gravar. Cada código vale uma vez.

## Onde mexer

| Quero mudar | Arquivo |
|---|---|
| Cores, tamanhos, layout | `css/site.css` |
| Comportamento da agenda | `js/agenda.js` |
| Regra de quais horários aparecem | `servidor/horarios.js` |
| O que é aceito em cada campo | `servidor/validacao.js` |
| Endereços da API | `servidor/index.js` |
| Tabelas e gatilhos | nova migração em `banco/migracoes/` |
| Serviços e expediente iniciais | `banco/dados-iniciais.sql` |

Depois de mudar algo, rode `npm run teste`. Os testes também servem de estudo: cada um descreve uma
regra em português e mostra como ela é usada.
