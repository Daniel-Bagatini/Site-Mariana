// Agenda: a cliente escolhe o serviço, a semana e um horário, e envia o pedido para a Mari.
// Serviços e horários vêm da API (pasta servidor/). O pedido só vale depois que a Mari confirma.
//
// Como o código se organiza: as funções "desenhar..." montam a tela a partir das variáveis do bloco
// "Estado"; as funções "escolher..." mudam essas variáveis e redesenham. Nada aqui é segurança:
// o servidor confere tudo de novo ao receber o pedido.
(() => {
  const secao = document.querySelector(".agenda");
  const raiz = secao?.querySelector("[data-agenda]");
  if (!raiz) return;

  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

  const parte = (nome) => secao.querySelector(`[data-${nome}]`);
  const estado = parte("estado");
  const listaServicos = parte("servicos");
  const mesTitulo = parte("mes");
  const semanas = parte("semanas");
  const anterior = parte("anterior");
  const proximo = parte("proximo");
  const periodo = parte("periodo");
  const grade = parte("grade");
  const resumo = parte("resumo");

  /** Cria um elemento. textContent, e não innerHTML: o conteúdo nunca vira código. */
  function criar(tag, classe, texto) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  // ---- API ----
  /** Devolve os dados ou lança um erro com `codigo` e uma mensagem que pode ir para a tela. */
  async function chamarApi(caminho, corpo) {
    let resposta, dados;
    try {
      resposta = await fetch(`/api/${caminho}`, corpo && {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo),
      });
      dados = await resposta.json();
    } catch {
      throw Object.assign(new Error("Sem conexão com a agenda. Confira sua internet e tente de novo."), { codigo: "sem_conexao" });
    }
    if (!resposta.ok) throw Object.assign(new Error(dados.mensagem), { codigo: dados.erro });
    return dados;
  }

  // ---- Datas (só o dia, sem horas; "hoje" vem da API, no fuso de São Paulo) ----
  const lerData = (texto) => {
    const [a, m, d] = texto.split("-").map(Number);
    return new Date(a, m - 1, d);
  };
  const somar = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const mesDe = (d, passo = 0) => new Date(d.getFullYear(), d.getMonth() + passo, 1);
  const domingoDe = (d) => somar(d, -d.getDay());
  const doisDigitos = (n) => String(n).padStart(2, "0");
  const chave = (d) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
  const diaDoMes = (d) => `${d.getDate() === 1 ? "1º" : d.getDate()} de ${MESES[d.getMonth()]}`;
  const setePartindoDe = (domingo) => Array.from({ length: 7 }, (_, i) => somar(domingo, i));
  const semZero = (hora) => hora.replace(/^0/, "");
  function somarMinutos(hora, minutos) {
    const [h, m] = hora.split(":").map(Number);
    const total = h * 60 + m + minutos;
    return `${doisDigitos(Math.floor(total / 60))}:${doisDigitos(total % 60)}`;
  }

  /** Domingos das semanas que aparecem na folha do mês, inclusive as que começam no mês anterior. */
  function semanasDo(umMes) {
    const lista = [];
    const ultimo = somar(mesDe(umMes, 1), -1);
    for (let d = domingoDe(umMes); d <= ultimo; d = somar(d, 7)) lista.push(d);
    return lista;
  }

  // ---- Estado ----
  let site; // o que veio de /api/site
  let hoje, primeiroMes, ultimoMes;
  let servico = null;
  let horarios = { grade: {}, dias: {} }; // o que veio de /api/horarios
  let mes = null;
  let semana = null;
  let escolha = null; // { dia, hora }

  // ---- Disponibilidade ----
  /** Todos os horários do dia, marcando os livres. Dia sem nenhum livre devolve lista vazia. */
  function horariosDo(dia) {
    const livres = horarios.dias[chave(dia)];
    if (!livres) return [];
    return horarios.grade[dia.getDay()].map((hora) => ({ hora, livre: livres.includes(hora) }));
  }
  const temVaga = (dia) => chave(dia) in horarios.dias;
  const semanaTemVaga = (domingo) => setePartindoDe(domingo).some(temVaga);
  const primeiraComVaga = (umMes) => semanasDo(umMes).find(semanaTemVaga) ?? null;

  // ---- Serviços ----
  function duracaoPorExtenso(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!h) return `${m} minutos`;
    return m ? `${h}h${doisDigitos(m)}` : `${h} ${h === 1 ? "hora" : "horas"}`;
  }

  // A API manda centavos (4550), e a tela mostra reais ("R$ 45,50").
  // Preço que a Mari ainda não definiu no painel chega vazio (null). Zero é diferente: é de graça mesmo.
  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const precoPorExtenso = (centavos) => (centavos === null ? "preço a combinar" : moeda.format(centavos / 100));

  function desenharServicos() {
    listaServicos.replaceChildren(...site.servicos.map((s) => {
      const opcao = criar("label", "servico");
      const radio = criar("input");
      radio.type = "radio";
      radio.name = "servico";
      radio.checked = s === servico;
      radio.addEventListener("change", () => {
        servico = s;
        buscarHorarios();
      });
      const detalhes = criar("small");
      detalhes.append(criar("span", "", duracaoPorExtenso(s.duracaoMin)), " ", criar("span", "preco", precoPorExtenso(s.precoCentavos)));
      opcao.append(radio, criar("b", "", s.nome), detalhes);
      return opcao;
    }));
  }

  // Cada busca ganha um número; se a resposta chegar atrasada, com número velho, é ignorada
  let ultimaBusca = 0;
  /** Busca os horários do serviço e mantém a semana e a hora escolhidas, se ainda servirem. */
  async function buscarHorarios(aviso = "") {
    const busca = ++ultimaBusca;
    raiz.setAttribute("aria-busy", "true");
    resumo.inert = true;
    try {
      const novos = await chamarApi(`horarios?servico=${servico.id}`);
      if (busca !== ultimaBusca) return; // a cliente já trocou de serviço de novo
      horarios = novos;
    } catch (erro) {
      if (busca === ultimaBusca) mostrarFalha(erro);
      return;
    }
    raiz.removeAttribute("aria-busy");
    resumo.inert = false;

    if (escolha && !horarios.dias[chave(escolha.dia)]?.includes(escolha.hora)) {
      aviso ||= "O horário escolhido não comporta esse serviço. Escolha outro.";
      escolha = null;
    }
    // Sem vaga na semana atual, procura a primeira do mês e, se preciso, dos meses seguintes
    if (!semana || !semanaTemVaga(semana)) {
      semana = primeiraComVaga(mes);
      for (let m = mes; !semana && m < ultimoMes;) {
        m = mesDe(m, 1);
        semana = primeiraComVaga(m);
        if (semana) mes = m;
      }
    }
    desenharCalendario();
    desenharGrade();
    desenharResumo(aviso);
    estado.hidden = true;
    raiz.hidden = false;
  }

  // ---- Calendário ----
  function desenharCalendario() {
    mesTitulo.textContent = `${MESES[mes.getMonth()]} ${mes.getFullYear()}`;
    anterior.disabled = mes <= primeiroMes;
    proximo.disabled = mes >= ultimoMes;

    semanas.replaceChildren(...semanasDo(mes).map((domingo) => {
      const dias = setePartindoDe(domingo);
      const vagas = dias.filter(temVaga).length;
      const linha = criar("button", "semana");
      linha.type = "button";
      linha.disabled = vagas === 0;
      linha.setAttribute("aria-pressed", String(+domingo === +semana));
      linha.setAttribute("aria-label",
        `Semana de ${diaDoMes(dias[0])} a ${diaDoMes(dias[6])}, ` +
        (vagas ? `${vagas} ${vagas === 1 ? "dia" : "dias"} com horário` : "sem horários"));
      for (const dia of dias) {
        const celula = criar("span", temVaga(dia) ? "dia" : "dia apagado", dia.getDate());
        if (+dia === +hoje) celula.classList.add("hoje");
        if (dia.getMonth() !== mes.getMonth()) celula.append(criar("small", "", MESES[dia.getMonth()].slice(0, 3)));
        linha.append(celula);
      }
      linha.addEventListener("click", () => escolherSemana(domingo));
      return linha;
    }));
  }

  function escolherSemana(domingo) {
    if (+domingo !== +semana) escolha = null;
    semana = domingo;
    for (const [i, s] of semanasDo(mes).entries()) {
      semanas.children[i].setAttribute("aria-pressed", String(+s === +semana));
    }
    desenharGrade();
    desenharResumo();
  }

  function mudarMes(passo) {
    mes = mesDe(mes, passo);
    desenharCalendario();
    // Mantém a semana se ela também aparece neste mês; senão, vai para a primeira com vaga
    if (!semanasDo(mes).some((s) => +s === +semana)) escolherSemana(primeiraComVaga(mes));
  }

  // ---- Grade de horários ----
  function desenharGrade() {
    if (!semana) {
      periodo.textContent = "Sem horários livres";
      grade.replaceChildren();
      return;
    }
    const dias = setePartindoDe(semana);
    const [a, b] = [dias[0], dias[6]];
    periodo.textContent = a.getMonth() === b.getMonth()
      ? `${a.getDate() === 1 ? "1º" : a.getDate()} a ${diaDoMes(b)}`
      : `${diaDoMes(a)} a ${diaDoMes(b)}`;

    const doDia = dias.map(horariosDo);
    // Uma linha por horário, para o mesmo horário ficar alinhado em todos os dias
    const linhas = [...new Set(doDia.flat().map((h) => h.hora))].sort();
    grade.style.setProperty("--linhas", linhas.length);

    grade.replaceChildren(...dias.map((dia, i) => {
      const aberto = temVaga(dia);
      const coluna = criar("div", aberto ? "coluna" : "coluna apagada");
      coluna.setAttribute("role", "group");
      coluna.setAttribute("aria-label", `${DIAS[i]}, ${diaDoMes(dia)}${aberto ? "" : ", sem horários"}`);

      const topo = criar("div", "coluna-topo", DIAS[i].slice(0, 3));
      topo.setAttribute("aria-hidden", "true");
      topo.append(criar("b", "", dia.getDate()));
      coluna.append(topo);

      for (const { hora, livre } of doDia[i]) {
        const botao = criar("button", "hora", semZero(hora));
        botao.type = "button";
        botao.dataset.hora = hora;
        botao.style.gridRow = linhas.indexOf(hora) + 2;
        botao.disabled = !livre;
        if (!livre) botao.setAttribute("aria-label", `${botao.textContent}, indisponível`);
        botao.setAttribute("aria-pressed", String(+dia === +escolha?.dia && hora === escolha?.hora));
        botao.addEventListener("click", () => escolherHora(dia, hora, botao));
        coluna.append(botao);
      }
      return coluna;
    }));
    pintarDuracao();
  }

  /** Cobre, a partir da hora escolhida, todos os horários que o serviço vai ocupar. */
  function pintarDuracao() {
    grade.querySelector(".duracao")?.remove();
    for (const b of grade.querySelectorAll(".coberta")) b.classList.remove("coberta");
    const inicio = grade.querySelector('[aria-pressed="true"]');
    if (!inicio) return;

    // Horas como "09:30" podem ser comparadas como texto, porque têm sempre o mesmo tamanho
    const fim = somarMinutos(escolha.hora, servico.duracaoMin);
    const cobertos = [...inicio.parentElement.querySelectorAll(".hora")]
      .filter((b) => b.dataset.hora > escolha.hora && b.dataset.hora < fim);
    for (const b of cobertos) b.classList.add("coberta");

    const linha = Number(inicio.style.gridRowStart);
    const faixa = criar("div", "duracao");
    faixa.style.gridRow = `${linha} / span ${cobertos.length + 1}`;
    const ultima = inicio.parentElement.lastElementChild.dataset.hora;
    faixa.classList.toggle("continua", (cobertos.at(-1) ?? inicio).dataset.hora === ultima);
    inicio.parentElement.insertBefore(faixa, inicio.parentElement.children[1]); // atrás dos botões
  }

  function escolherHora(dia, hora, botao) {
    const desmarcar = botao.getAttribute("aria-pressed") === "true";
    grade.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    escolha = desmarcar ? null : { dia, hora };
    botao.setAttribute("aria-pressed", String(!desmarcar));
    pintarDuracao();
    desenharResumo();
  }

  // \u00a0: espaço que não quebra a linha no meio do horário
  const escolhaPorExtenso = () =>
    `${DIAS[escolha.dia.getDay()]}, ${diaDoMes(escolha.dia)}, ` +
    `das\u00a0${semZero(escolha.hora)}\u00a0às\u00a0${semZero(somarMinutos(escolha.hora, servico.duracaoMin))}`;
  const servicoPorExtenso = () =>
    `${servico.nome}, ${duracaoPorExtenso(servico.duracaoMin)}, ${precoPorExtenso(servico.precoCentavos)}`;

  function desenharResumo(aviso = "") {
    resumo.replaceChildren();
    resumo.classList.toggle("visivel", Boolean(escolha || aviso));
    if (!escolha) {
      if (aviso) resumo.append(criar("p", "", aviso));
      return;
    }
    const texto = criar("p");
    texto.append(criar("strong", "", escolhaPorExtenso()), servicoPorExtenso());
    const botao = criar("button", "solicitar", "Solicitar horário");
    botao.type = "button";
    botao.addEventListener("click", abrirPedido);
    resumo.append(texto, botao);
  }

  // ---- Pedido: nome, WhatsApp e envio ----
  const janela = parte("pedido");
  const formulario = parte("formulario");
  const enviado = parte("enviado");
  const erroDoPedido = parte("pedido-erro");
  const enviar = parte("enviar");
  const tituloDoPedido = parte("pedido-titulo");

  function abrirPedido() {
    tituloDoPedido.textContent = "Pedir este horário";
    parte("pedido-escolha").replaceChildren(criar("span", "", escolhaPorExtenso()), criar("br"), servicoPorExtenso());
    erroDoPedido.textContent = "";
    formulario.hidden = false;
    enviado.hidden = true;
    janela.showModal();
    formulario.elements.nome.focus();
    prepararTurnstile();
  }

  /**
   * No celular, ir ao WhatsApp e voltar pausa a página, e a verificação pode vencer sem aviso.
   * Nesse caso pede outra e reenvia uma vez, sem a cliente precisar fazer nada.
   */
  async function enviarPedido(dados) {
    try {
      await chamarApi("pedidos", { ...dados, turnstile: await respostaDoTurnstile() });
    } catch (erro) {
      if (erro.codigo !== "verificacao_vencida") throw erro;
      reiniciarTurnstile();
      await chamarApi("pedidos", { ...dados, turnstile: await respostaDoTurnstile() });
    }
  }

  formulario.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (enviar.disabled) return;
    enviar.disabled = true;
    enviar.textContent = "Enviando…";
    erroDoPedido.textContent = "";
    try {
      await enviarPedido({
        servico: servico.id, data: chave(escolha.dia), hora: escolha.hora,
        nome: formulario.elements.nome.value, telefone: formulario.elements.telefone.value,
      });
      tituloDoPedido.textContent = "Pedido enviado";
      formulario.hidden = true;
      enviado.hidden = false;
      tituloDoPedido.focus();
      escolha = null;
      buscarHorarios();
    } catch (erro) {
      // Horário perdido: volta para a grade já atualizada. Outros erros ficam no formulário, para corrigir.
      if (erro.codigo === "horario_ocupado") {
        janela.close();
        escolha = null;
        buscarHorarios(erro.message);
      } else {
        erroDoPedido.textContent = erro.message;
      }
    } finally {
      reiniciarTurnstile(); // cada verificação vale para um envio só
      enviar.disabled = false;
      enviar.textContent = "Enviar pedido";
    }
  });

  for (const botao of janela.querySelectorAll("[data-fechar]")) botao.addEventListener("click", () => janela.close());

  // ---- Turnstile (proteção contra robôs), carregado só quando a cliente vai pedir ----
  let widget = null;
  let carregando = null;
  // Promessa que o Turnstile cumpre. (Promise.withResolvers faria o mesmo, mas falta em iPhones antigos.)
  function novaVerificacao() {
    const v = {};
    v.promise = new Promise((ok) => { v.resolve = ok; });
    return v;
  }
  let verificacao = novaVerificacao();
  const FALHA_DO_TURNSTILE = "Não foi possível verificar o pedido. Recarregue a página e tente de novo.";

  function prepararTurnstile() {
    carregando ??= new Promise((ok, falha) => {
      const script = criar("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onload = ok;
      script.onerror = falha;
      document.head.append(script);
    }).then(() => {
      widget = window.turnstile.render(parte("turnstile"), {
        sitekey: site.turnstile, language: "pt-br", size: "flexible", appearance: "interaction-only",
        theme: "light", // o formulário é branco; sem isto, a caixinha segue o tema do aparelho
        callback: (resposta) => verificacao.resolve(resposta),
        "expired-callback": () => { verificacao = novaVerificacao(); },
      });
    }).catch(() => { carregando = null; });
  }

  function respostaDoTurnstile() {
    const demora = new Promise((_, falha) => setTimeout(() => falha(new Error(FALHA_DO_TURNSTILE)), 20000));
    return Promise.race([verificacao.promise, demora]);
  }

  function reiniciarTurnstile() {
    verificacao = novaVerificacao();
    if (widget !== null) window.turnstile.reset(widget);
  }

  // ---- WhatsApp ----
  const zap = parte("whatsapp");
  zap.addEventListener("click", (e) => {
    if (site?.whatsapp) return;
    e.preventDefault();
    parte("whatsapp-aviso").textContent = "O número da Mari ainda não foi cadastrado no site.";
  });
  function prepararWhatsapp() {
    if (!site.whatsapp) return;
    const mensagem = "Oi, Mari! Vi seu site e queria falar sobre um horário.";
    zap.href = `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(mensagem)}`;
    zap.target = "_blank";
    zap.rel = "noopener";
  }

  // ---- Início ----
  function mostrarFalha(erro) {
    raiz.hidden = true;
    const botao = criar("button", "solicitar", "Tentar de novo");
    botao.type = "button";
    botao.addEventListener("click", iniciar);
    estado.replaceChildren(criar("p", "", erro.message), botao);
    estado.hidden = false;
  }

  async function iniciar() {
    estado.replaceChildren(criar("p", "", "Carregando os horários…"));
    estado.hidden = false;
    try {
      site = await chamarApi("site");
      if (!site.servicos.length) throw new Error("A agenda está fechada no momento.");
    } catch (erro) {
      mostrarFalha(erro);
      return;
    }
    hoje = lerData(site.hoje);
    primeiroMes = mesDe(hoje);
    ultimoMes = mesDe(lerData(site.ultimoDia));
    mes ??= primeiroMes;
    servico = site.servicos.find((s) => s.id === servico?.id) ?? site.servicos[0];

    const prazo = site.prazoCancelamentoHoras;
    if (prazo) {
      parte("prazo").textContent = `Se precisar cancelar, avise a Mari pelo WhatsApp com ${prazo} ${prazo === 1 ? "hora" : "horas"} de antecedência.`;
      parte("prazo").hidden = false;
    }
    prepararWhatsapp();
    desenharServicos();
    await buscarHorarios();
  }

  anterior.addEventListener("click", () => mudarMes(-1));
  proximo.addEventListener("click", () => mudarMes(1));
  iniciar();
})();
