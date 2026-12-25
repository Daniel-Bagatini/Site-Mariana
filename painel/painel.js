// Painel da Mari. Cada aba é uma função que busca os dados na API e devolve o que vai na tela.
// As regras (quem pode, o que se cruza, o que é válido) ficam no servidor.
//
// Para entender o funcionamento, comece pelo fim do arquivo: abrirAba() olha o # do endereço, chama a
// função da aba e põe o resultado na tela. Depois de qualquer mudança (marcar, cancelar, remover), o
// código chama abrirAba() de novo, em vez de consertar pedaços da tela: é mais simples e nunca fica diferente do banco.
//
// O painel se divide em: pecas.js (botões, formulários, datas), calendario.js, resumo.js (aba Resumo) e
// este, com as outras abas.
import {
  criarCalendario, marcarEscolha, marcasDeClientes, marcasDeFolgas, primeiroDoMes, rolarAte, ultimoDoMes,
} from "./calendario.js";
import { criar } from "./comum.js";
import {
  abrirJanela, api, avisar, botao, campo, campoDeReais, confirmar, descreverFolga, DIAS, diaDoMes, diaPorExtenso,
  emReais, escolha, fecharJanela, formulario, hoje, iniciarMaiuscula, janela, lerReais, paraCampo, parte, semZero,
} from "./pecas.js";
import { abaResumo } from "./resumo.js";

const conteudo = parte("conteudo");
const contador = parte("contador");

// ---- WhatsApp: abre a conversa com a mensagem pronta; quem envia é a Mari ----
const MENSAGENS = {
  confirmado: (a) => `Seu horário está confirmado: ${diaPorExtenso(a.data)}, às ${semZero(a.inicio)}, ${a.servico}. Até lá!`,
  recusado: (a) => `Não vou conseguir te atender em ${diaDoMes(a.data)}, às ${semZero(a.inicio)}. Vamos ver outro horário?`,
  cancelado: (a) => `Precisei cancelar seu horário de ${diaDoMes(a.data)}, às ${semZero(a.inicio)}. Vamos marcar outro?`,
};
/** O endereço wa.me abre o WhatsApp com o texto já escrito, mas não envia nada sozinho. */
function linkDoWhatsapp(a, texto, mensagem = "") {
  const link = criar("a", "botao whatsapp", texto);
  const saudacao = `Oi, ${a.cliente.split(" ")[0]}! Aqui é a Mari. `;
  link.href = `https://wa.me/${a.telefone}?text=${encodeURIComponent(saudacao + mensagem)}`;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

/** "5551999990000" vira "(51) 99999-0000". */
function telefonePorExtenso(telefone) {
  const n = telefone.slice(2);
  return `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}`;
}

/** Cartão de um agendamento. A hora vem em uma "unha": pintada se confirmado, só o contorno se pendente. */
function cartao(a, { mostrarDia = false } = {}) {
  const el = criar("article", `cartao ${a.situacao}`);
  const corpo = criar("div", "cartao-corpo");
  if (mostrarDia) corpo.append(criar("p", "cartao-dia", diaPorExtenso(a.data)));
  corpo.append(
    criar("h3", "", a.cliente),
    criar("p", "", a.servico),
    criar("p", "cartao-detalhe", `Até ${semZero(a.fim)} · ${telefonePorExtenso(a.telefone)}`),
  );
  if (a.livreEm > a.fim) corpo.append(criar("p", "cartao-detalhe", `Intervalo até ${semZero(a.livreEm)}`));
  el.append(criar("div", "unha", semZero(a.inicio)), corpo);
  return el;
}

/** Muda a situação e troca os botões do cartão `el` pelo resultado e pelo aviso à cliente. */
async function responder(a, situacao, el, aoTerminar) {
  await api("PUT", `agendamentos/${a.id}`, { situacao });
  const nomes = { confirmado: "Confirmado", recusado: "Recusado", cancelado: "Cancelado" };
  el.className = `cartao ${situacao}`;
  el.querySelector(".botoes").replaceChildren(
    criar("p", "resultado", nomes[situacao]),
    linkDoWhatsapp(a, "Avisar no WhatsApp", MENSAGENS[situacao](a)),
  );
  aoTerminar?.();
}

// ---- Aba Pedidos ----
let pedidosNaTela = "";
function mostrarContador(total) {
  contador.textContent = total;
  contador.hidden = total === 0;
  contador.setAttribute("aria-label", `${total} aguardando resposta`);
  document.title = total ? `(${total}) Painel da Mari` : "Painel da Mari";
}

async function abaPedidos() {
  const { agendamentos } = await api("GET", "agendamentos?situacao=pendente");
  mostrarContador(agendamentos.length);
  pedidosNaTela = agendamentos.map((a) => a.id).join();
  if (!agendamentos.length) return [criar("p", "vazio", "Nenhum pedido esperando resposta.")];

  return agendamentos.map((a) => {
    const el = cartao(a, { mostrarDia: true });
    const botoes = criar("div", "botoes");
    const terminou = () => mostrarContador(Number(contador.textContent) - 1);
    botoes.append(
      botao("Recusar", "vazado", () => confirmar(
        "Recusar pedido", `O horário de ${a.cliente} volta a ficar livre no site. Não dá para desfazer.`, "Recusar",
        () => responder(a, "recusado", el, terminou),
      )),
      botao("Aceitar", "cheio", () => responder(a, "confirmado", el, terminou)),
    );
    if (a.data < hoje()) el.querySelector(".cartao-dia").append(" (já passou)");
    el.append(botoes);
    return el;
  });
}

/** Procura pedidos novos de tempos em tempos, sem mexer na tela se nada mudou. */
async function procurarPedidos() {
  if (document.hidden) return;
  try {
    const { agendamentos } = await api("GET", "agendamentos?situacao=pendente");
    mostrarContador(agendamentos.length);
    const novos = agendamentos.some((a) => !pedidosNaTela.includes(a.id));
    if (novos && abaAtual() === "pedidos" && !janela.open) {
      await abrirAba();
      avisar("Chegou um pedido novo.");
    }
  } catch { /* sem conexão agora: tenta de novo na próxima */ }
}

// ---- Aba Agenda: o calendário é o foco; os detalhes só aparecem ao tocar em um dia ----
// Ficam fora da função para a Mari encontrar o mesmo dia aberto ao voltar de outra aba
let mesDaAgenda = null; // primeiro dia do mês na tela
let diaDaAgenda = null; // dia aberto, ou null
async function abaAgenda() {
  mesDaAgenda ??= primeiroDoMes(hoje());
  const datas = `de=${mesDaAgenda}&ate=${ultimoDoMes(mesDaAgenda)}`;
  const [{ agendamentos }, { folgas }] = await Promise.all([api("GET", `agendamentos?${datas}`), api("GET", `folgas?${datas}`)]);
  // Função, e não lista pronta: depois de um cancelamento, a próxima chamada já vem sem ele
  const ativos = () => agendamentos.filter((a) => ["pendente", "confirmado"].includes(a.situacao));

  const detalhe = criar("section", "dia");
  detalhe.setAttribute("aria-live", "polite"); // o leitor de tela lê o que aparecer aqui
  const novoCalendario = () => {
    const novo = criarCalendario({
      mes: mesDaAgenda,
      marcas: [...marcasDeFolgas(folgas), ...marcasDeClientes(ativos())],
      legenda: ["confirmado", "pendente", "folga"],
      aoTrocarMes: async (mes) => {
        [mesDaAgenda, diaDaAgenda] = [mes, null];
        await abrirAba();
      },
      aoTocar: (data) => {
        diaDaAgenda = diaDaAgenda === data ? null : data; // tocar de novo no mesmo dia fecha
        mostrarDia();
        if (diaDaAgenda) rolarAte(calendario);
      },
    });
    marcarEscolha(novo, { de: diaDaAgenda ?? undefined });
    return novo;
  };
  let calendario = novoCalendario();

  /** Mostra embaixo do calendário as clientes do dia aberto, ou a dica se nenhum estiver. */
  function mostrarDia() {
    marcarEscolha(calendario, { de: diaDaAgenda ?? undefined });
    if (!diaDaAgenda) {
      detalhe.replaceChildren(criar("p", "dia-vazio", "Toque em um dia para ver as clientes, os horários e os serviços."));
      return;
    }
    const doDia = ativos().filter((a) => a.data === diaDaAgenda);
    detalhe.replaceChildren(
      criar("h2", "", iniciarMaiuscula(diaPorExtenso(diaDaAgenda))),
      ...folgas.filter((f) => f.data === diaDaAgenda).map((f) => criar("p", "dia-folga", descreverFolga(f))),
      ...(doDia.length ? doDia.map((a) => cartaoDaAgenda(a, () => {
        // Tira a cancelada do calendário, mas deixa o cartão aberto, com o botão de avisar a cliente
        a.situacao = "cancelado";
        const novo = novoCalendario();
        calendario.replaceWith(novo);
        calendario = novo;
      })) : [criar("p", "dia-vazio", "Ninguém marcado.")]),
    );
  }
  mostrarDia();
  return [calendario, detalhe, botao("Marcar cliente", "cheio largo", abrirLancamento)];
}

/** Cartão com os botões da Agenda. `aoCancelar` roda depois que o servidor aceita o cancelamento. */
function cartaoDaAgenda(a, aoCancelar) {
  const el = cartao(a);
  const botoes = criar("div", "botoes");
  if (a.situacao === "pendente") {
    const ver = criar("a", "botao cheio", "Responder pedido");
    ver.href = "#pedidos";
    botoes.append(ver);
  } else {
    botoes.append(
      botao("Cancelar", "vazado", () => confirmar(
        "Cancelar horário", `O horário de ${a.cliente} volta a ficar livre no site. Não dá para desfazer.`, "Cancelar horário",
        () => responder(a, "cancelado", el, aoCancelar),
      )),
      linkDoWhatsapp(a, "WhatsApp"),
    );
  }
  el.append(botoes);
  return el;
}

// De meia em meia hora, das 6:00 às 23:30
const HORAS_DE_INICIO = Array.from({ length: 36 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** Janela "Marcar cliente", para quem combinou direto pelo WhatsApp. Já entra confirmado. */
async function abrirLancamento() {
  const [{ servicos }, { intervaloMin }] = await Promise.all([api("GET", "servicos"), api("GET", "configuracao")]);
  const ativos = servicos.filter((s) => s.ativo);

  const minutos = campo("Minutos de intervalo", { name: "intervalo", type: "number", inputMode: "numeric", min: 1, max: 240, step: 1 });
  const intervalo = criar("div", "opcional");
  intervalo.append(minutos, criar("p", "nota", `Pode ser qualquer tempo, de 1 a 240 minutos. O site não oferece esse horário para outra cliente.${
    intervaloMin ? ` Soma com os ${intervaloMin} minutos de sempre, que estão nos Ajustes.` : ""}`));
  const comIntervalo = campo("Adicionar um intervalo depois desta cliente", { name: "comIntervalo", type: "checkbox" });
  const mostrarIntervalo = (sim) => {
    intervalo.hidden = !sim;
    // Escondido, o campo também é desligado. Senão, o navegador recusaria o envio por causa de um
    // campo que ela não vê.
    minutos.querySelector("input").required = sim;
    minutos.querySelector("input").disabled = !sim;
  };
  mostrarIntervalo(false);
  comIntervalo.querySelector("input").addEventListener("change", (e) => mostrarIntervalo(e.target.checked));

  const form = formulario([
    campo("Nome da cliente", { name: "nome", required: true, minLength: 2, maxLength: 80, autocomplete: "off" }),
    campo("WhatsApp, com DDD", { name: "telefone", type: "tel", required: true, maxLength: 30, autocomplete: "off" }),
    campo("Serviço", { name: "servico", opcoes: ativos.map((s) => [s.id, `${s.nome} (${s.duracaoMin} min)`]) }),
    campo("Dia", { name: "data", type: "date", required: true, value: diaDaAgenda ?? hoje() }),
    campo("Hora de início", { name: "hora", required: true, opcoes: [["", "Escolha"], ...HORAS_DE_INICIO.map((h) => [h, semZero(h)])] }),
    comIntervalo, intervalo,
    criar("p", "nota", "Aqui você pode marcar no almoço, em folga ou fora do expediente. Só não dá para marcar em cima de outra cliente."),
  ], "Marcar", async (c) => {
    await api("POST", "agendamentos", {
      nome: c.nome.value, telefone: c.telefone.value, servico: Number(c.servico.value), data: c.data.value, hora: c.hora.value,
      // Só inclui `intervaloExtra` se a caixa estiver marcada
      ...(c.comIntervalo.checked && { intervaloExtra: c.intervalo.valueAsNumber }),
    });
    fecharJanela();
    [mesDaAgenda, diaDaAgenda] = [primeiroDoMes(c.data.value), c.data.value]; // abre no dia marcado
    await abrirAba();
    avisar("Horário marcado.");
  });
  form.append(botao("Voltar", "vazado", fecharJanela));
  abrirJanela("Marcar cliente", form);
}

// ---- Aba Folgas ----
async function abaFolgas() {
  const { folgas } = await api("GET", "folgas");
  const horas = criar("div", "dupla");
  horas.hidden = true;
  horas.append(campo("Das", { name: "inicio", type: "time" }), campo("Até as", { name: "fim", type: "time" }));
  const parcial = campo("Só uma parte do dia", { name: "parcial", type: "checkbox" });
  parcial.querySelector("input").addEventListener("change", (e) => {
    horas.hidden = !e.target.checked;
    for (const i of horas.querySelectorAll("input")) i.required = e.target.checked;
  });
  // O comum é folgar um dia só: o último dia só aparece quando ela escolhe "Vários dias"
  const primeiro = campo("Dia da folga", { name: "data", type: "date", required: true, min: hoje() });
  const ultimo = campo("Último dia", { name: "ate", type: "date", min: hoje() });
  const datas = criar("div");
  datas.append(primeiro, ultimo);
  const mostrarDatas = (quantos) => {
    const varios = quantos === "varios";
    datas.className = varios ? "dupla" : "";
    primeiro.firstChild.textContent = varios ? "Primeiro dia" : "Dia da folga";
    ultimo.hidden = !varios;
    ultimo.querySelector("input").required = varios;
  };
  mostrarDatas("um");
  // O calendário do último dia já abre a partir do primeiro
  primeiro.querySelector("input").addEventListener("change", (e) => { ultimo.querySelector("input").min = e.target.value || hoje(); });

  const quantos = escolha("Quantos dias", "quantos", [["um", "Um dia"], ["varios", "Vários dias"]], "um", mostrarDatas);
  const form = formulario([quantos, datas, parcial, horas], "Marcar folga", async (c) => {
    const { agendamentosNoPeriodo: n } = await api("POST", "folgas", {
      data: c.data.value,
      ...(c.quantos.value === "varios" && { ate: c.ate.value }),
      ...(c.parcial.checked && { inicio: c.inicio.value, fim: c.fim.value }),
    });
    await abrirAba();
    avisar(n ? `Folga marcada. Atenção: ${n === 1 ? "1 cliente continua marcada" : `${n} clientes continuam marcadas`} nesse período.` : "Folga marcada.");
  });

  const lista = criar("ul", "lista");
  lista.append(...folgas.map((f) => {
    const item = criar("li");
    const texto = criar("div");
    texto.append(criar("strong", "", diaPorExtenso(f.data)), criar("span", "", descreverFolga(f)));
    item.append(texto, botao("Remover", "vazado", async () => {
      await api("DELETE", `folgas/${f.id}`);
      await abrirAba();
      avisar("Folga removida.");
    }));
    return item;
  }));
  return [form, criar("h2", "", "Próximas folgas"), folgas.length ? lista : criar("p", "vazio", "Nenhuma folga marcada.")];
}

// ---- Aba Ajustes ----
function secao(titulo, ...partes) {
  const el = criar("details", "secao");
  el.append(criar("summary", "", titulo), ...partes);
  return el;
}

function formularioDeServico(s) {
  const form = formulario([
    campo("Nome", { name: "nome", required: true, minLength: 2, maxLength: 60, value: s?.nome ?? "" }),
    campo("Duração em minutos", { name: "duracao", type: "number", required: true, min: 5, max: 720, step: 5, value: s?.duracaoMin ?? 60 }),
    campoDeReais("Preço em reais", { name: "preco", value: paraCampo(s?.precoCentavos) }),
    criar("p", "nota", "As clientes veem este preço no site. Se ficar vazio, lá aparece \"Preço a combinar\". Ele também calcula seus ganhos: se você mudar, o preço novo vale para os próximos horários e completa os que estavam sem valor."),
    campo("Aparece no site", { name: "ativo", type: "checkbox", checked: s?.ativo ?? true }),
  ], s ? "Salvar" : "Adicionar serviço", async (c) => {
    const corpo = { nome: c.nome.value, duracaoMin: c.duracao.valueAsNumber, precoCentavos: lerReais(c.preco.value), ativo: c.ativo.checked };
    await api(s ? "PUT" : "POST", s ? `servicos/${s.id}` : "servicos", corpo);
    fecharJanela();
    await abrirAba("Serviços");
    avisar("Serviço salvo.");
  });
  form.append(botao("Voltar", "vazado", fecharJanela));
  return form;
}

function secaoServicos(servicos) {
  const lista = criar("ul", "lista");
  lista.append(...servicos.map((s) => {
    const item = criar("li", s.ativo ? "" : "apagado");
    const texto = criar("div");
    texto.append(criar("strong", "", s.nome), criar("span", "", `${s.duracaoMin} min · ${s.precoCentavos === null ? "sem preço" : emReais(s.precoCentavos)}${s.ativo ? "" : " · fora do site"}`));
    item.append(texto, botao("Editar", "vazado", () => abrirJanela("Editar serviço", formularioDeServico(s))));
    return item;
  }));
  return secao("Serviços", lista, botao("Novo serviço", "cheio", () => abrirJanela("Novo serviço", formularioDeServico())));
}

function secaoExpediente(dias) {
  const linhas = DIAS.map((nome, i) => {
    const d = dias.find((x) => x.diaSemana === i);
    const grupo = criar("fieldset", "expediente");
    const horas = criar("div", "horas");
    horas.append(
      campo("Primeira cliente", { name: `inicio${i}`, type: "time", value: d?.inicio ?? "09:00", required: true }),
      campo("Última cliente", { name: `ultimo${i}`, type: "time", value: d?.ultimoInicio ?? "18:00", required: true }),
      campo("Almoço, das", { name: `almoco${i}`, type: "time", value: d ? d.almocoInicio ?? "" : "12:00" }),
      campo("até as", { name: `volta${i}`, type: "time", value: d ? d.almocoFim ?? "" : "13:00" }),
    );
    const atende = campo(iniciarMaiuscula(nome), { name: `atende${i}`, type: "checkbox", checked: Boolean(d) });
    const mostrar = (sim) => {
      horas.hidden = !sim;
      for (const e of horas.querySelectorAll("input")) e.disabled = !sim;
    };
    atende.querySelector("input").addEventListener("change", (e) => mostrar(e.target.checked));
    mostrar(Boolean(d));
    grupo.append(atende, horas);
    return grupo;
  });
  return secao("Dias e horários", formulario([
    criar("p", "nota", "\"Última cliente\" é a hora em que a última pode começar. Quem já está marcada não muda. Sem almoço, deixe os dois campos vazios."),
    ...linhas,
  ], "Salvar horários", async (c) => {
    const novos = DIAS.map((_, i) => i).filter((i) => c[`atende${i}`].checked).map((i) => ({
      diaSemana: i, inicio: c[`inicio${i}`].value, ultimoInicio: c[`ultimo${i}`].value,
      almocoInicio: c[`almoco${i}`].value || null, almocoFim: c[`volta${i}`].value || null,
    }));
    await api("PUT", "expediente", { dias: novos });
    avisar("Horários salvos.");
  }));
}

function secaoConfiguracao(config) {
  return secao("Intervalo, prazos e WhatsApp", formulario([
    campo("Intervalo entre clientes, em minutos", { name: "intervalo", type: "number", required: true, min: 0, max: 240, step: 5, value: config.intervaloMin }),
    criar("p", "nota", "Vale para os próximos pedidos. Zero deixa uma cliente logo depois da outra."),
    campo("Meses abertos no site, contando este", { name: "meses", type: "number", required: true, min: 1, max: 12, value: config.mesesAbertos }),
    campo("Horas de antecedência para a cliente cancelar", { name: "prazo", type: "number", min: 0, max: 720, value: config.prazoCancelamentoHoras ?? "" }),
    campo("Seu WhatsApp, com DDD", { name: "whatsapp", type: "tel", maxLength: 30, value: config.whatsapp ? telefonePorExtenso(config.whatsapp) : "" }),
    criar("p", "nota", "O prazo e o número aparecem no site. Deixe vazio para não mostrar."),
  ], "Salvar", async (c) => {
    await api("PUT", "configuracao", {
      ...config,
      intervaloMin: c.intervalo.valueAsNumber,
      mesesAbertos: c.meses.valueAsNumber,
      prazoCancelamentoHoras: c.prazo.value === "" ? null : c.prazo.valueAsNumber,
      whatsapp: c.whatsapp.value.trim() || null,
    });
    avisar("Ajustes salvos.");
  }));
}

function secaoAparelhos(acessos) {
  const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const lista = criar("ul", "lista");
  lista.append(...acessos.map((a) => {
    const item = criar("li");
    const texto = criar("div");
    texto.append(
      criar("strong", "", a.nome + (a.emUso ? " (este)" : "")),
      criar("span", "", a.usadoEm ? `Entrou em ${dataCurta(a.usadoEm)}` : `Cadastrado em ${dataCurta(a.criadoEm)}`),
    );
    item.append(texto, botao("Remover", "vazado", () => confirmar(
      "Remover acesso", `"${a.nome}" sai do painel agora e não entra mais. Faça isso se perder o aparelho.`, "Remover",
      async () => {
        await api("DELETE", `acessos/${a.id}`);
        await abrirAba("Aparelhos com acesso");
        avisar("Acesso removido.");
      },
    )));
    return item;
  }));
  return secao("Aparelhos com acesso", lista,
    botao("Adicionar outro aparelho", "cheio", async () => {
      const { codigo, minutos } = await api("POST", "convites");
      const link = campo("Abra este link no outro aparelho", { type: "text", readOnly: true, value: `${location.origin}/painel/entrar#convite=${codigo}` });
      const botoes = criar("div", "botoes");
      botoes.append(botao("Voltar", "vazado", fecharJanela), botao("Copiar link", "cheio", async () => {
        await navigator.clipboard.writeText(link.querySelector("input").value);
        avisar("Link copiado.");
      }));
      abrirJanela("Adicionar aparelho", link,
        criar("p", "nota", `Vale uma vez, por ${minutos} minutos. Quem abrir o link ganha acesso ao painel: não mande para mais ninguém.`), botoes);
    }));
}

async function abaAjustes(aberta) {
  const [{ servicos }, { dias }, config, { acessos }] = await Promise.all([
    api("GET", "servicos"), api("GET", "expediente"), api("GET", "configuracao"), api("GET", "acessos"),
  ]);
  const secoes = [secaoServicos(servicos), secaoExpediente(dias), secaoConfiguracao(config), secaoAparelhos(acessos)];
  for (const s of secoes) s.open = s.firstChild.textContent === aberta;
  return [...secoes, botao("Sair do painel", "vazado largo", async () => {
    await api("POST", "sair");
    location.replace("/painel/entrar");
  })];
}

// ---- Troca de abas, pelo # do endereço: o botão de voltar do celular funciona ----
// O que vem depois do # : [título, função que monta a aba]
const ABAS = {
  pedidos: ["Pedidos", abaPedidos], agenda: ["Agenda", abaAgenda],
  resumo: ["Resumo", () => abaResumo(abrirAba)], folgas: ["Folgas", abaFolgas], ajustes: ["Ajustes", abaAjustes],
};
const abaAtual = () => (location.hash.slice(1) in ABAS ? location.hash.slice(1) : "pedidos");

let ultimaTroca = 0;
/**
 * Monta a aba do endereço e troca a tela por ela. `detalhe` é só para Ajustes: diz qual seção deixar aberta.
 * Se o servidor falhar, mostra o motivo e um botão para tentar de novo.
 */
async function abrirAba(detalhe) {
  const troca = ++ultimaTroca;
  const nome = abaAtual();
  const [titulo, montar] = ABAS[nome];
  parte("titulo").textContent = titulo;
  for (const link of document.querySelectorAll(".abas a")) {
    if (link.hash === `#${nome}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  conteudo.setAttribute("aria-busy", "true");
  let partes;
  try {
    partes = await montar(detalhe);
  } catch (erro) {
    partes = [criar("p", "vazio", erro.message), botao("Tentar de novo", "cheio", () => abrirAba())];
  }
  if (troca !== ultimaTroca) return; // já trocou de aba enquanto carregava
  conteudo.className = nome;
  conteudo.replaceChildren(...partes);
  conteudo.removeAttribute("aria-busy");
}

// Tocar em uma aba só muda o #; é esta função que percebe e troca a tela
window.addEventListener("hashchange", () => {
  if (janela.open) fecharJanela();
  conteudo.replaceChildren();
  window.scrollTo(0, 0);
  abrirAba();
});
// Procura pedidos novos ao voltar para o painel e a cada minuto
document.addEventListener("visibilitychange", procurarPedidos);
setInterval(procurarPedidos, 60_000);

await abrirAba();
if (abaAtual() !== "pedidos") procurarPedidos();
