// Painel da Mari. Cada aba é uma função que busca os dados na API e devolve o que vai na tela.
// As regras (quem pode, o que se cruza, o que é válido) ficam no servidor.
import { chamarApi, criar } from "./comum.js";

const parte = (nome) => document.querySelector(`[data-${nome}]`);
const conteudo = parte("conteudo");
const aviso = parte("aviso");
const contador = parte("contador");
const janela = parte("janela");

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

// ---- Datas: texto "AAAA-MM-DD", como na API ----
const emUTC = (data) => new Date(`${data}T00:00:00Z`);
const somarDias = (data, n) => new Date(+emUTC(data) + n * 86_400_000).toISOString().slice(0, 10);
const diaDaSemana = (data) => emUTC(data).getUTCDay();
function diaDoMes(data) {
  const [, m, d] = data.split("-").map(Number);
  return `${d === 1 ? "1º" : d} de ${MESES[m - 1]}`;
}
const diaPorExtenso = (data) => `${DIAS[diaDaSemana(data)]}, ${diaDoMes(data)}`;
const iniciarMaiuscula = (texto) => texto[0].toUpperCase() + texto.slice(1);
const semZero = (hora) => hora.replace(/^0/, "");
/** Hoje em São Paulo, mesmo que o aparelho esteja em outro fuso. */
const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

// ---- Peças de tela ----
async function api(metodo, caminho, corpo) {
  try {
    return await chamarApi(metodo, `painel/${caminho}`, corpo);
  } catch (erro) {
    if (erro.codigo === "sem_acesso") location.replace("/painel/entrar"); // sessão vencida ou cancelada
    throw erro;
  }
}

let sumir;
function avisar(texto) {
  aviso.textContent = texto;
  clearTimeout(sumir);
  sumir = setTimeout(() => { aviso.textContent = ""; }, 6000);
}

/** Botão que fica travado enquanto a ação roda e mostra o erro, se houver. */
function botao(texto, classe, acao) {
  const b = criar("button", `botao ${classe}`, texto);
  b.type = "button";
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await acao();
    } catch (erro) {
      avisar(erro.message);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

function campo(rotulo, atributos) {
  const { opcoes, ...resto } = atributos;
  const label = criar("label", resto.type === "checkbox" ? "marcar" : "");
  const entrada = criar(opcoes ? "select" : "input");
  for (const [valor, texto] of opcoes ?? []) entrada.append(new Option(texto, valor));
  Object.assign(entrada, resto);
  if (resto.type === "checkbox") label.append(entrada, rotulo);
  else label.append(rotulo, entrada);
  return label;
}

/** Formulário simples: `enviar` recebe os campos por nome. O erro aparece junto do botão. */
function formulario(partes, textoDoBotao, enviar) {
  const form = criar("form");
  const erro = criar("p", "erro");
  erro.setAttribute("role", "alert");
  const b = criar("button", "botao cheio", textoDoBotao);
  form.append(...partes, erro, b);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    b.disabled = true;
    erro.textContent = "";
    try {
      await enviar(form.elements);
    } catch (falha) {
      erro.textContent = falha.message;
    } finally {
      b.disabled = false;
    }
  });
  return form;
}

function abrirJanela(titulo, ...partes) {
  const h = criar("h2", "", titulo);
  h.id = "janela-titulo";
  janela.replaceChildren(h, ...partes);
  janela.showModal();
}
const fecharJanela = () => janela.close();

function confirmar(titulo, texto, textoDoBotao, acao) {
  const botoes = criar("div", "botoes");
  botoes.append(
    botao("Voltar", "vazado", fecharJanela),
    botao(textoDoBotao, "cheio", async () => {
      fecharJanela();
      await acao();
    }),
  );
  abrirJanela(titulo, criar("p", "", texto), botoes);
}

// ---- WhatsApp: abre a conversa com a mensagem pronta; quem envia é a Mari ----
const MENSAGENS = {
  confirmado: (a) => `Seu horário está confirmado: ${diaPorExtenso(a.data)}, às ${semZero(a.inicio)}, ${a.servico}. Até lá!`,
  recusado: (a) => `Não vou conseguir te atender em ${diaDoMes(a.data)}, às ${semZero(a.inicio)}. Vamos ver outro horário?`,
  cancelado: (a) => `Precisei cancelar seu horário de ${diaDoMes(a.data)}, às ${semZero(a.inicio)}. Vamos marcar outro?`,
};
function linkDoWhatsapp(a, texto, mensagem = "") {
  const link = criar("a", "botao whatsapp", texto);
  const saudacao = `Oi, ${a.cliente.split(" ")[0]}! Aqui é a Mari. `;
  link.href = `https://wa.me/${a.telefone}?text=${encodeURIComponent(saudacao + mensagem)}`;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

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
  el.append(criar("div", "unha", semZero(a.inicio)), corpo);
  return el;
}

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

// ---- Aba Agenda ----
let domingo = null;
async function abaAgenda() {
  domingo ??= somarDias(hoje(), -diaDaSemana(hoje()));
  const sabado = somarDias(domingo, 6);
  const [{ agendamentos }, { folgas }] = await Promise.all([
    api("GET", `agendamentos?de=${domingo}&ate=${sabado}`), api("GET", "folgas"),
  ]);
  const ativos = agendamentos.filter((a) => ["pendente", "confirmado"].includes(a.situacao));

  const mudar = (dias) => async () => {
    domingo = somarDias(domingo, dias);
    await abrirAba();
  };
  const mesmoMes = domingo.slice(0, 7) === sabado.slice(0, 7);
  const periodo = `${mesmoMes ? diaDoMes(domingo).split(" ")[0] : diaDoMes(domingo)} a ${diaDoMes(sabado)}`;
  const semana = criar("div", "semana");
  const [antes, depois] = [botao("‹", "seta", mudar(-7)), botao("›", "seta", mudar(7))];
  antes.setAttribute("aria-label", "Semana anterior");
  depois.setAttribute("aria-label", "Próxima semana");
  semana.append(antes, criar("h2", "", periodo), depois);

  const dias = Array.from({ length: 7 }, (_, i) => somarDias(domingo, i)).map((data) => {
    const bloco = criar("section", data === hoje() ? "dia hoje" : "dia");
    bloco.append(criar("h3", "dia-titulo", diaPorExtenso(data) + (data === hoje() ? " (hoje)" : "")));
    for (const f of folgas.filter((x) => x.data === data)) bloco.append(criar("p", "dia-folga", descreverFolga(f)));
    const doDia = ativos.filter((a) => a.data === data);
    if (!doDia.length) bloco.append(criar("p", "dia-vazio", "Ninguém marcado."));
    bloco.append(...doDia.map((a) => {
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
            () => responder(a, "cancelado", el),
          )),
          linkDoWhatsapp(a, "WhatsApp"),
        );
      }
      el.append(botoes);
      return el;
    }));
    return bloco;
  });
  return [botao("Marcar cliente", "cheio largo", abrirLancamento), semana, ...dias];
}

/** Para quem combinou direto pelo WhatsApp. Já entra confirmado. */
async function abrirLancamento() {
  const { servicos } = await api("GET", "servicos");
  const ativos = servicos.filter((s) => s.ativo);
  const form = formulario([
    campo("Nome da cliente", { name: "nome", required: true, minLength: 2, maxLength: 80, autocomplete: "off" }),
    campo("WhatsApp, com DDD", { name: "telefone", type: "tel", required: true, maxLength: 30, autocomplete: "off" }),
    campo("Serviço", { name: "servico", opcoes: ativos.map((s) => [s.id, `${s.nome} (${s.duracaoMin} min)`]) }),
    campo("Dia", { name: "data", type: "date", required: true, value: hoje() }),
    campo("Hora de início", { name: "hora", type: "time", required: true }),
    criar("p", "nota", "Aqui você pode marcar no almoço, em folga ou fora do expediente. Só não dá para marcar em cima de outra cliente."),
  ], "Marcar", async (c) => {
    await api("POST", "agendamentos", {
      nome: c.nome.value, telefone: c.telefone.value, servico: Number(c.servico.value), data: c.data.value, hora: c.hora.value,
    });
    fecharJanela();
    domingo = somarDias(c.data.value, -diaDaSemana(c.data.value));
    await abrirAba();
    avisar("Horário marcado.");
  });
  form.append(botao("Voltar", "vazado", fecharJanela));
  abrirJanela("Marcar cliente", form);
}

// ---- Aba Folgas ----
const diaInteiro = (f) => f.inicio === "00:00" && f.fim === "24:00";
const descreverFolga = (f) => (diaInteiro(f) ? "Folga o dia todo" : `Folga das ${semZero(f.inicio)} às ${semZero(f.fim)}`);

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
  const datas = criar("div", "dupla");
  datas.append(
    campo("Primeiro dia", { name: "data", type: "date", required: true, min: hoje() }),
    campo("Último dia (opcional)", { name: "ate", type: "date", min: hoje() }),
  );
  const form = formulario([datas, parcial, horas], "Marcar folga", async (c) => {
    const { agendamentosNoPeriodo: n } = await api("POST", "folgas", {
      data: c.data.value,
      ...(c.ate.value && { ate: c.ate.value }),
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
    campo("Aparece no site", { name: "ativo", type: "checkbox", checked: s?.ativo ?? true }),
  ], s ? "Salvar" : "Adicionar serviço", async (c) => {
    const corpo = { nome: c.nome.value, duracaoMin: c.duracao.valueAsNumber, ativo: c.ativo.checked };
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
    texto.append(criar("strong", "", s.nome), criar("span", "", `${s.duracaoMin} min${s.ativo ? "" : " · fora do site"}`));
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
const ABAS = {
  pedidos: ["Pedidos", abaPedidos], agenda: ["Agenda", abaAgenda], folgas: ["Folgas", abaFolgas], ajustes: ["Ajustes", abaAjustes],
};
const abaAtual = () => (location.hash.slice(1) in ABAS ? location.hash.slice(1) : "pedidos");

let ultimaTroca = 0;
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

window.addEventListener("hashchange", () => {
  if (janela.open) fecharJanela();
  conteudo.replaceChildren();
  window.scrollTo(0, 0);
  abrirAba();
});
document.addEventListener("visibilitychange", procurarPedidos);
setInterval(procurarPedidos, 60_000);

await abrirAba();
if (abaAtual() !== "pedidos") procurarPedidos();
