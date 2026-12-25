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

### Limite de tentativas
`servidor/limite.js` conta as chamadas de cada endereço de internet: 20 pedidos por hora e 40 chamadas à
entrada do painel a cada 10 minutos. Passou disso, a resposta é "espere um pouco". O banco guarda só um
resumo do endereço, e apaga quando o prazo vence.

### O que vai ao ar
`ferramentas/montar.js` copia para `publicar/` só os arquivos do site e junta o servidor em um arquivo.
Imagens, estilos e scripts são entregues direto pela Cloudflare; o resto passa por `servidor/index.js`.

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

## Onde mexer

| Quero mudar | Arquivo |
|---|---|
| Cores e fontes, do site e do painel | `css/base.css` |
| Tamanhos e layout do site | `css/site.css` |
| Comportamento da agenda | `js/agenda.js` |
| Regra de quais horários aparecem | `servidor/horarios.js` |
| Telas do painel | `painel/painel.js` e `painel/painel.css` |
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
