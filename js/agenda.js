// Agenda: a cliente escolhe a semana no calendário e um horário na grade.
(() => {
  const raiz = document.querySelector("[data-agenda]");
  const dados = window.AGENDA;
  if (!raiz || !dados) return;

  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

  const parte = (nome) => raiz.querySelector(`[data-${nome}]`);
  const mesTitulo = parte("mes");
  const semanas = parte("semanas");
  const anterior = parte("anterior");
  const proximo = parte("proximo");
  const periodo = parte("periodo");
  const grade = parte("grade");
  const resumo = parte("resumo");
  const zap = parte("whatsapp");

  // ---- Datas (sempre no horário local, sem horas) ----
  const agora = new Date();
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const somar = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const domingoDe = (d) => somar(d, -d.getDay());
  const doisDigitos = (n) => String(n).padStart(2, "0");
  const chave = (d) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
  const diaDoMes = (d) => `${d.getDate() === 1 ? "1º" : d.getDate()} de ${MESES[d.getMonth()]}`;
  const setePartindoDe = (domingo) => Array.from({ length: 7 }, (_, i) => somar(domingo, i));

  const primeiroMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const ultimoMes = new Date(hoje.getFullYear(), hoje.getMonth() + dados.mesesAbertos - 1, 1);
  const fim = new Date(hoje.getFullYear(), hoje.getMonth() + dados.mesesAbertos, 0);

  // ---- Disponibilidade ----
  function horariosDo(dia) {
    const k = chave(dia);
    if (dia < hoje || dia > fim || dados.diasFechados.includes(k)) return [];
    const ocupados = dados.ocupados[k] ?? [];
    const minutos = agora.getHours() * 60 + agora.getMinutes();
    return dados.expediente[dia.getDay()].map((hora) => {
      const [h, m] = hora.split(":").map(Number);
      const passou = +dia === +hoje && h * 60 + m <= minutos;
      return { hora, livre: !passou && !ocupados.includes(hora) };
    });
  }
  const temVaga = (dia) => horariosDo(dia).some((h) => h.livre);

  function semanasDo(mes) {
    const lista = [];
    const ultimo = new Date(mes.getFullYear(), mes.getMonth() + 1, 0);
    for (let d = domingoDe(mes); d <= ultimo; d = somar(d, 7)) lista.push(d);
    return lista;
  }
  const primeiraComVaga = (mes) => semanasDo(mes).find((s) => setePartindoDe(s).some(temVaga)) ?? null;

  // ---- Estado ----
  let mes = primeiroMes;
  let semana = primeiraComVaga(mes);
  while (!semana && mes < ultimoMes) {
    mes = new Date(mes.getFullYear(), mes.getMonth() + 1, 1);
    semana = primeiraComVaga(mes);
  }
  let escolha = null; // { dia, hora }

  function criar(tag, classe, texto) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (texto !== undefined) el.textContent = texto;
    return el;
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
    mes = new Date(mes.getFullYear(), mes.getMonth() + passo, 1);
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

    const horarios = dias.map(horariosDo);
    // Uma linha por horário, para o mesmo horário ficar alinhado em todos os dias
    const linhas = [...new Set(horarios.flat().map((h) => h.hora))].sort();
    grade.style.setProperty("--linhas", linhas.length);

    grade.replaceChildren(...dias.map((dia, i) => {
      const aberto = horarios[i].some((h) => h.livre);
      const coluna = criar("div", aberto ? "coluna" : "coluna apagada");
      coluna.setAttribute("role", "group");
      coluna.setAttribute("aria-label", `${DIAS[i]}, ${diaDoMes(dia)}${aberto ? "" : ", sem horários"}`);

      const topo = criar("div", "coluna-topo", DIAS[i].slice(0, 3));
      topo.setAttribute("aria-hidden", "true");
      topo.append(criar("b", "", dia.getDate()));
      coluna.append(topo);
      if (!aberto) return coluna;

      for (const { hora, livre } of horarios[i]) {
        const botao = criar("button", "hora", hora.replace(/^0/, ""));
        botao.type = "button";
        botao.style.gridRow = linhas.indexOf(hora) + 2;
        botao.disabled = !livre;
        if (!livre) botao.setAttribute("aria-label", `${botao.textContent}, indisponível`);
        botao.setAttribute("aria-pressed", String(+dia === +escolha?.dia && hora === escolha?.hora));
        botao.addEventListener("click", () => escolherHora(dia, hora, botao));
        coluna.append(botao);
      }
      return coluna;
    }));
  }

  function escolherHora(dia, hora, botao) {
    const desmarcar = botao.getAttribute("aria-pressed") === "true";
    grade.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    escolha = desmarcar ? null : { dia, hora };
    botao.setAttribute("aria-pressed", String(!desmarcar));
    desenharResumo();
  }

  // ---- Solicitação ----
  function desenharResumo(solicitado = false) {
    resumo.replaceChildren();
    resumo.classList.toggle("visivel", Boolean(escolha));
    if (!escolha) return;

    const { dia, hora } = escolha;
    const texto = criar("p");
    texto.append(criar("strong", "", `${DIAS[dia.getDay()]}, ${diaDoMes(dia)}, às ${hora.replace(/^0/, "")}`));
    resumo.append(texto);

    if (solicitado) {
      // TODO: enviar o pedido para a Mari quando existir o banco de dados
      texto.append(" Horário escolhido. Esta é uma prévia do site: o pedido ainda não é enviado para a Mari.");
      return;
    }
    const botao = criar("button", "solicitar", "Solicitar horário");
    botao.type = "button";
    botao.addEventListener("click", () => {
      desenharResumo(true);
      resumo.focus({ preventScroll: true });
    });
    resumo.append(botao);
  }

  // ---- WhatsApp ----
  const avisoZap = parte("whatsapp-aviso");
  if (dados.whatsapp) {
    const mensagem = "Oi, Mari! Vi seu site e queria falar sobre um horário.";
    zap.href = `https://wa.me/${dados.whatsapp}?text=${encodeURIComponent(mensagem)}`;
    zap.target = "_blank";
    zap.rel = "noopener";
  } else {
    zap.addEventListener("click", (e) => {
      e.preventDefault();
      avisoZap.textContent = "O número da Mari ainda não foi cadastrado no site.";
    });
  }

  anterior.addEventListener("click", () => mudarMes(-1));
  proximo.addEventListener("click", () => mudarMes(1));

  desenharCalendario();
  desenharGrade();
  desenharResumo();
  raiz.hidden = false;
})();
