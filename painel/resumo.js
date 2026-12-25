// Aba Resumo: calendário do mês e, embaixo, os ganhos, as despesas e o lucro do mês, de um dia ou
// de um período. As contas são feitas no servidor (servidor/financeiro.js); aqui só se mostra.
//
// Como ler este arquivo:
//   1. "O que está escolhido": as variáveis que dizem o que está aberto na tela.
//   2. abaResumo(): busca o mês, monta o calendário e chama atualizar() a cada toque.
//   3. montarDetalhe(): decide o que aparece embaixo do calendário, usando as funções seguintes.
//   4. "Janelas": os formulários de valor, ganho e despesa.
//
// O caminho de um toque: tocarNoDia() muda `modo` e `dia` > atualizar() busca os números >
// montarDetalhe() cria os elementos > eles entram no lugar dos antigos.
import {
  criarCalendario, marcarEscolha, marcasDeClientes, marcasDeFolgas, mudarMes, primeiroDoMes, rolarAte, ultimoDoMes,
} from "./calendario.js";
import { criar } from "./comum.js";
import {
  abrirJanela, api, avisar, botao, campo, campoDeReais, descreverFolga, diaDaSemana, diaDoMes, diaPorExtenso,
  emReais, escolha, fecharJanela, formulario, hoje, iniciarMaiuscula, lerReais, paraCampo, semZero, somarDias,
} from "./pecas.js";

// ---- O que está escolhido (continua ao trocar de aba) ----
let mes = null; // primeiro dia do mês na tela
let modo = "mes"; // "mes", "dia" ou "periodo"
let dia = null;
let periodo = null; // { de, ate }; `ate` fica null entre o primeiro e o segundo toque no calendário
// Função abrirAba(), do painel.js, que refaz a aba inteira. Vem por parâmetro porque painel.js já importa
// este arquivo: se este também importasse o outro, um dependeria do outro para começar.
let redesenhar;

/** plural(2, "cliente", "clientes") dá "2 clientes". */
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Data inicial e final do que está escolhido, ou null se ainda falta escolher. */
function intervalo() {
  if (modo === "mes") return { de: mes, ate: ultimoDoMes(mes) };
  if (modo === "dia") return dia && { de: dia, ate: dia };
  return periodo?.ate ? periodo : null;
}
/** Pede ao servidor os totais e as listas entre duas datas. O formato está em verResumo(). */
const buscar = ({ de, ate }) => api("GET", `resumo?de=${de}&ate=${ate}`);

/** Monta a aba. Devolve os elementos na ordem em que aparecem; quem os põe na tela é abrirAba(). */
export async function abaResumo(abrirAba) {
  redesenhar = abrirAba;
  mes ??= primeiroDoMes(hoje());
  const doMes = await buscar({ de: mes, ate: ultimoDoMes(mes) });

  const calendario = criarCalendario({
    mes,
    marcas: [
      ...marcasDeFolgas(doMes.folgas), ...marcasDeClientes(doMes.agendamentos),
      ...doMes.porFora.map((item) => ({ tipo: "por-fora", item })), ...doMes.despesas.map((item) => ({ tipo: "despesa", item })),
    ],
    legenda: ["confirmado", "pendente", "por-fora", "despesa", "folga"],
    aoTrocarMes: async (novo) => {
      mes = novo;
      if (modo === "dia") [modo, dia] = ["mes", null];
      await redesenhar();
    },
    aoTocar: tocarNoDia,
  });
  const detalhe = criar("section", "detalhe");
  const modos = escolha("Ver os números de", "modo", [["mes", "Mês"], ["dia", "Dia"], ["periodo", "Período"]], modo, (novo) => {
    modo = novo;
    // Tocou em "Dia" sem ter escolhido um: abre hoje ou, se o mês na tela for outro, o dia 1º dele
    if (modo === "dia") dia ??= hoje().startsWith(mes.slice(0, 7)) ? hoje() : mes;
    atualizar();
  });

  // Cada busca ganha um número. Se ela tocar no dia 5 e logo no dia 6, a resposta do 5 pode chegar por
  // último; como o número dela já é velho, é ignorada e não cobre a do 6.
  let ultimaBusca = 0;
  /** Deixa a tela de acordo com o que está escolhido agora. */
  async function atualizar() {
    const busca = ++ultimaBusca;
    if (modo === "periodo") marcarEscolha(calendario, { de: periodo?.de, ate: periodo?.ate ?? periodo?.de }, true);
    else marcarEscolha(calendario, { de: modo === "dia" ? dia : undefined });
    modos.querySelector(`[value="${modo}"]`).checked = true;
    detalhe.setAttribute("aria-busy", "true");
    let partes;
    try {
      const datas = intervalo();
      // O mês já foi buscado para o calendário; só dia e período precisam de outra chamada
      const dados = datas && (modo === "mes" ? doMes : await buscar(datas));
      partes = montarDetalhe(dados, atualizar);
    } catch (erro) {
      partes = [criar("p", "vazio", erro.message), botao("Tentar de novo", "cheio", atualizar)];
    }
    if (busca !== ultimaBusca) return;
    detalhe.replaceChildren(...partes);
    detalhe.removeAttribute("aria-busy");
  }

  /** O que um toque no calendário faz depende do modo. */
  async function tocarNoDia(data) {
    if (modo === "periodo") {
      // Primeiro toque começa, o segundo termina; de trás para a frente também vale
      if (!periodo || periodo.ate) periodo = { de: data, ate: null };
      else periodo = data < periodo.de ? { de: data, ate: periodo.de } : { ...periodo, ate: data };
    } else if (modo === "dia" && dia === data) {
      modo = "mes"; // tocar de novo no mesmo dia fecha
      dia = null;
    } else {
      modo = "dia";
      dia = data;
    }
    await atualizar();
    if (modo === "dia") rolarAte(calendario);
  }

  await atualizar();
  return [calendario, modos, detalhe];
}

// ---- Detalhe: mês, dia ou período ----
/** Tudo o que fica embaixo dos botões Mês, Dia e Período. `dados` é null se falta escolher as datas. */
function montarDetalhe(dados, atualizar) {
  const partes = [];
  if (modo === "dia") partes.push(criar("h2", "", iniciarMaiuscula(diaPorExtenso(dia))));
  if (modo === "periodo") partes.push(escolherPeriodo(atualizar));
  if (!dados) {
    partes.push(criar("p", "vazio", periodo ? "Toque no último dia no calendário." : "Toque no primeiro dia no calendário ou preencha as datas."));
    return partes;
  }

  partes.push(mostrarTotais(dados.totais));
  for (const f of modo === "dia" ? dados.folgas : []) partes.push(criar("p", "dia-folga", descreverFolga(f)));
  if (modo !== "dia" && dados.servicos.length) partes.push(tabelaDeServicos(dados.servicos));

  // As listas vazias vêm como null: `??` põe um texto no lugar, e `if` deixa de fora
  const clientes = listaDeClientes(dados.agendamentos);
  const porFora = listaPorFora(dados.porFora);
  const despesas = listaDeDespesas(dados.despesas);
  if (modo === "dia") {
    partes.push(
      criar("h3", "grupo", "Clientes"), clientes ?? criar("p", "", "Ninguém marcado."),
      ...(porFora ? [criar("h3", "grupo", "Ganhos por fora"), porFora] : []),
      criar("h3", "grupo", "Despesas"), despesas ?? criar("p", "", "Nenhuma despesa."),
    );
  } else {
    // Em um mês a lista pode ser longa: fica fechada até ela tocar
    if (clientes) partes.push(recolher(`Clientes (${dados.agendamentos.length})`, clientes));
    if (porFora) partes.push(recolher(`Ganhos por fora (${dados.porFora.length})`, porFora));
    if (despesas) partes.push(recolher(`Despesas (${dados.despesas.length})`, despesas));
  }
  const botoes = criar("div", "botoes");
  botoes.append(
    botao("Adicionar ganho", "cheio", () => abrirGanho()),
    botao("Adicionar despesa", "vazado", () => abrirDespesa()),
  );
  partes.push(botoes);
  return partes;
}

/** Datas "De" e "Até" e os atalhos. É outro jeito de fazer o mesmo que tocar em dois dias no calendário. */
function escolherPeriodo(atualizar) {
  const caixa = criar("div", "periodo");
  const datas = criar("div", "dupla");
  const de = campo("De", { type: "date", value: periodo?.de ?? "" });
  const ate = campo("Até", { type: "date", value: periodo?.ate ?? "" });
  const [inicio, fim] = [de, ate].map((c) => c.querySelector("input"));
  for (const entrada of [inicio, fim]) {
    entrada.addEventListener("change", () => {
      if (!inicio.value || !fim.value) return; // ainda falta uma das datas
      // Datas em "AAAA-MM-DD" podem ser comparadas como texto. Se vierem trocadas, desvira.
      periodo = inicio.value <= fim.value ? { de: inicio.value, ate: fim.value } : { de: fim.value, ate: inicio.value };
      atualizar();
    });
  }
  datas.append(de, ate);

  const domingo = somarDias(hoje(), -diaDaSemana(hoje()));
  const mesPassado = mudarMes(hoje(), -1);
  const ano = hoje().slice(0, 4);
  const atalhos = criar("div", "atalhos");
  for (const [texto, inicial, final] of [
    ["Esta semana", domingo, somarDias(domingo, 6)],
    ["Mês passado", mesPassado, ultimoDoMes(mesPassado)],
    ["Este ano", `${ano}-01-01`, `${ano}-12-31`],
  ]) {
    atalhos.append(botao(texto, "vazado", () => {
      periodo = { de: inicial, ate: final };
      return atualizar();
    }));
  }
  caixa.append(datas, atalhos);
  return caixa;
}

/** Quadro com ganhos, despesas e lucro, e os avisos do que ainda não entrou na conta. */
function mostrarTotais(t) {
  const caixa = criar("div", "totais");
  const lista = criar("dl");
  for (const [nome, valor, classe] of [["Ganhos", t.ganhos, ""], ["Despesas", t.despesas, ""], ["Lucro", t.lucro, "lucro"]]) {
    const par = criar("div", classe);
    par.append(criar("dt", "", nome), criar("dd", "", emReais(valor)));
    lista.append(par);
  }
  caixa.append(lista);
  if (t.marcados) {
    caixa.append(criar("p", "nota", `Ainda por atender: ${plural(t.marcados, "cliente", "clientes")}, ${emReais(t.previsto)}. Entra nos ganhos depois do horário.`));
  }
  if (t.semValor) {
    caixa.append(criar("p", "nota alerta", `${plural(t.semValor, "atendimento está", "atendimentos estão")} sem valor e não ${t.semValor === 1 ? "entra" : "entram"} na conta. Toque na cliente para informar.`));
  }
  return caixa;
}

/** Quantos trabalhos de cada tipo e quanto renderam. */
function tabelaDeServicos(servicos) {
  const tabela = criar("table", "servicos-feitos");
  tabela.append(criar("caption", "", "Trabalhos realizados"));
  const cabeca = criar("tr");
  for (const texto of ["Serviço", "Feitos", "Ganhos"]) {
    const th = criar("th", "", texto);
    th.scope = "col";
    cabeca.append(th);
  }
  tabela.createTHead().append(cabeca);
  const corpo = tabela.createTBody();
  for (const s of servicos) {
    const linha = corpo.insertRow();
    linha.append(criar("td", "", s.nome), criar("td", "", s.quantidade), criar("td", "", emReais(s.ganhos)));
  }
  return tabela;
}

/** Lista que abre e fecha ao tocar no título. O navegador já faz isso sozinho com <details>. */
function recolher(titulo, lista) {
  const el = criar("details", "secao");
  el.append(criar("summary", "", titulo), lista);
  return el;
}

// ---- Listas: cada linha é um botão que abre a edição ----
/**
 * Uma linha das listas. `tipo` dá a cor da borda, a mesma do calendário. Sem `aoTocar`, a linha só informa:
 * é o caso do pedido sem resposta, que se responde na aba Pedidos.
 */
function linha(tipo, principal, detalhe, valor, aoTocar) {
  const item = criar("li", tipo);
  const alvo = aoTocar ? botao("", "linha", aoTocar) : criar("div", "linha");
  const texto = criar("span", "linha-texto");
  texto.append(criar("strong", "", principal), criar("span", "", detalhe));
  alvo.append(texto, criar("span", "linha-valor", valor));
  item.append(alvo);
  return item;
}

function listaDeClientes(agendamentos) {
  if (!agendamentos.length) return null;
  const lista = criar("ul", "lista linhas");
  lista.append(...agendamentos.map((a) => {
    const quando = `${modo === "dia" ? "" : `${diaDoMes(a.data)}, `}${semZero(a.inicio)} às ${semZero(a.fim)}`;
    if (a.situacao === "pendente") return linha("pendente", a.cliente, `${quando} · ${a.servico}`, "Sem resposta");
    const valor = a.valorCentavos === null ? "Pôr valor" : emReais(a.valorCentavos);
    return linha("confirmado", a.cliente, `${quando} · ${a.servico}${a.realizado ? "" : " · ainda por atender"}`, valor, () => abrirValor(a));
  }));
  return lista;
}

function listaPorFora(ganhos) {
  if (!ganhos.length) return null;
  const lista = criar("ul", "lista linhas");
  lista.append(...ganhos.map((g) => {
    const detalhe = [modo === "dia" ? "" : diaDoMes(g.data), g.observacao].filter(Boolean).join(" · ");
    return linha("por-fora", g.servico, detalhe, emReais(g.valorCentavos), () => abrirGanho(g));
  }));
  return lista;
}

function listaDeDespesas(despesas) {
  if (!despesas.length) return null;
  const lista = criar("ul", "lista linhas");
  lista.append(...despesas.map((d) =>
    linha("despesa", d.descricao, modo === "dia" ? "" : diaDoMes(d.data), emReais(d.valorCentavos), () => abrirDespesa(d))));
  return lista;
}

// ---- Janelas ----
/** O fim de toda janela: fecha, refaz a aba com os números novos e avisa. */
async function terminar(mensagem) {
  fecharJanela();
  await redesenhar();
  avisar(mensagem);
}

/** Corrige quanto a cliente pagou: desconto, cobrança a mais ou serviço que estava sem preço. */
function abrirValor(a) {
  const form = formulario([
    criar("p", "", `${a.cliente}, ${diaDoMes(a.data)} às ${semZero(a.inicio)}. ${a.servico}.`),
    campoDeReais("Quanto ela pagou, em reais", { name: "valor", value: paraCampo(a.valorCentavos) }),
    criar("p", "nota", "Se ela não veio, cancele o horário na aba Agenda para ele não contar como ganho."),
  ], "Salvar", async (c) => {
    await api("PUT", `valores/${a.id}`, { valorCentavos: lerReais(c.valor.value) });
    await terminar("Valor salvo.");
  });
  form.append(botao("Voltar", "vazado", fecharJanela));
  abrirJanela("Valor do atendimento", form);
}

/** Dia que já vem preenchido: o que está aberto, ou um do mês que está na tela. */
function diaSugerido() {
  if (modo === "dia") return dia;
  return hoje().startsWith(mes.slice(0, 7)) ? hoje() : mes;
}

/** Voltar e, se já existe, Excluir. */
function botoesDaJanela(excluir) {
  const botoes = criar("div", "botoes");
  botoes.append(botao("Voltar", "vazado", fecharJanela));
  if (excluir) botoes.append(botao("Excluir", "vazado", excluir));
  return botoes;
}

const OUTRO = "outro"; // valor da opção "Outro" na lista de serviços
/**
 * Serviço feito sem passar pela agenda. A mesma janela serve para criar e para editar: sem `g`, o ganho é
 * novo; com `g`, os campos já vêm preenchidos e aparece o botão Excluir.
 */
async function abrirGanho(g) {
  const servicos = (await api("GET", "servicos")).servicos.filter((s) => s.ativo);
  // Um ganho antigo pode ter um serviço que saiu da lista ou foi escrito à mão: nesse caso, abre em "Outro"
  const daLista = servicos.find((s) => s.nome === g?.servico);
  const inicial = g ? daLista : servicos[0];

  const tipo = campo("Tipo de serviço", {
    name: "servico", opcoes: [...servicos.map((s) => [s.id, s.nome]), [OUTRO, "Outro"]], value: inicial?.id ?? OUTRO,
  });
  const outro = campo("Qual serviço", { name: "outro", minLength: 2, maxLength: 60, autocomplete: "off", value: g && !daLista ? g.servico : "" });
  const valor = campoDeReais("Valor em reais", { name: "valor", required: true, value: paraCampo(g ? g.valorCentavos : inicial?.precoCentavos) });

  const [lista, texto, dinheiro] = [tipo.querySelector("select"), outro.querySelector("input"), valor.querySelector("input")];
  /** O campo "Qual serviço" só existe para quem escolheu "Outro". */
  const mostrarOutro = () => {
    outro.hidden = lista.value !== OUTRO;
    texto.required = !outro.hidden;
  };
  mostrarOutro();
  let digitouValor = Boolean(g); // o preço do serviço só é sugerido enquanto ela não escrever o dela
  dinheiro.addEventListener("input", () => { digitouValor = true; });
  lista.addEventListener("change", () => {
    mostrarOutro();
    if (!digitouValor) dinheiro.value = paraCampo(servicos.find((s) => String(s.id) === lista.value)?.precoCentavos);
  });

  const sugerido = diaSugerido();
  const form = formulario([
    ...(g ? [] : [criar("p", "nota", "Para serviços feitos por fora. As clientes da agenda já entram sozinhas nos ganhos.")]),
    tipo, outro, valor,
    campo("Dia", { name: "data", type: "date", required: true, max: hoje(), value: g?.data ?? (sugerido > hoje() ? hoje() : sugerido) }),
    campo("Observação (opcional)", { name: "observacao", rows: 2, maxLength: 200, value: g?.observacao ?? "" }),
  ], g ? "Salvar" : "Adicionar", async (c) => {
    const corpo = {
      servico: lista.value === OUTRO ? c.outro.value : servicos.find((s) => String(s.id) === lista.value).nome,
      valorCentavos: lerReais(c.valor.value), data: c.data.value, observacao: c.observacao.value.trim() || null,
    };
    await api(g ? "PUT" : "POST", g ? `ganhos/${g.id}` : "ganhos", corpo);
    await terminar("Ganho salvo.");
  });
  form.append(botoesDaJanela(g && (async () => {
    await api("DELETE", `ganhos/${g.id}`);
    await terminar("Ganho excluído.");
  })));
  abrirJanela(g ? "Editar ganho" : "Novo ganho", form);
}

/** Como abrirGanho(): sem `d`, a despesa é nova; com `d`, é uma edição. */
function abrirDespesa(d) {
  const form = formulario([
    campo("O que foi", { name: "descricao", required: true, minLength: 2, maxLength: 80, autocomplete: "off", placeholder: "Esmaltes", value: d?.descricao ?? "" }),
    campoDeReais("Valor em reais", { name: "valor", required: true, value: paraCampo(d?.valorCentavos) }),
    campo("Dia", { name: "data", type: "date", required: true, value: d?.data ?? diaSugerido() }),
  ], d ? "Salvar" : "Adicionar", async (c) => {
    const corpo = { descricao: c.descricao.value, valorCentavos: lerReais(c.valor.value), data: c.data.value };
    await api(d ? "PUT" : "POST", d ? `despesas/${d.id}` : "despesas", corpo);
    await terminar("Despesa salva.");
  });
  form.append(botoesDaJanela(d && (async () => {
    await api("DELETE", `despesas/${d.id}`);
    await terminar("Despesa excluída.");
  })));
  abrirJanela(d ? "Editar despesa" : "Nova despesa", form);
}
