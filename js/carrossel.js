// Carrossel contínuo. Tudo passa por uma única velocidade que persegue um alvo,
// por isso parar, voltar a andar e soltar o arrasto são sempre graduais.
(() => {
  const PASSEIO = 32;   // px por segundo
  const SUAVIDADE = 0.55; // segundos; maior = para mais devagar

  const carrossel = document.querySelector("[data-carrossel]");
  const trilho = carrossel?.querySelector(".trilho");
  if (!trilho || !trilho.children.length) return;

  const originais = [...trilho.children];
  const botao = document.querySelector("[data-pausar]");
  const menosMovimento = matchMedia("(prefers-reduced-motion: reduce)");

  // Fixa inclinação e altura em cada foto, para as cópias saírem iguais
  // mesmo quando o total de fotos não for múltiplo de 8.
  for (const item of originais) {
    const estilo = getComputedStyle(item);
    for (const p of ["--angulo", "--desnivel"]) item.style.setProperty(p, estilo.getPropertyValue(p));
  }

  let largura = 0;      // largura de um conjunto completo de fotos
  let folga = 0;        // sempre há uma foto fora da tela à esquerda, porque inclinada ela invade a borda
  let posicao = 0;
  let velocidade = 0;
  let pausado = menosMovimento.matches;
  let sobreFoto = false;
  let visivel = true;
  let arrasto = null;
  let anterior = 0;
  let quadro = 0;

  function clonar() {
    const li = originais.map((item) => {
      const copia = item.cloneNode(true);
      copia.setAttribute("aria-hidden", "true");
      copia.querySelector("img").alt = "";
      return copia;
    });
    trilho.append(...li);
  }

  function medir() {
    const proporcao = largura ? posicao / largura : 0;
    // getBoundingClientRect mantém as frações de pixel; offsetLeft arredonda e daria um tranco na volta
    const esquerda = (i) => trilho.children[i].getBoundingClientRect().left;
    largura = esquerda(originais.length) - esquerda(0);
    folga = esquerda(1) - esquerda(0);
    posicao = proporcao * largura;
    while (trilho.offsetWidth < largura + carrossel.clientWidth + folga * 2) clonar();
    desenhar();
  }

  function desenhar() {
    posicao = ((posicao % largura) + largura) % largura;
    trilho.style.transform = `translate3d(${-posicao - folga}px, 0, 0)`;
  }

  function animar(agora) {
    const dt = Math.min((agora - anterior) / 1000, 0.05);
    anterior = agora;
    if (!arrasto) {
      const alvo = pausado || sobreFoto ? 0 : PASSEIO;
      velocidade += (alvo - velocidade) * (1 - Math.exp(-dt / SUAVIDADE));
      posicao += velocidade * dt;
      desenhar();
    }
    quadro = requestAnimationFrame(animar);
  }

  function ligar() {
    cancelAnimationFrame(quadro);
    if (!visivel) return;
    anterior = performance.now();
    quadro = requestAnimationFrame(animar);
  }

  function rotular() {
    botao.textContent = pausado ? "Passar fotos" : "Pausar fotos";
  }

  carrossel.addEventListener("pointerover", (e) => {
    if (e.pointerType === "mouse") sobreFoto = Boolean(e.target.closest("li"));
  });
  carrossel.addEventListener("pointerleave", () => { sobreFoto = false; });

  carrossel.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    arrasto = { id: e.pointerId, x: e.clientX, t: e.timeStamp };
    velocidade = 0;
    carrossel.setPointerCapture(e.pointerId);
    carrossel.classList.add("arrastando");
  });
  carrossel.addEventListener("pointermove", (e) => {
    if (arrasto?.id !== e.pointerId) return;
    const dx = arrasto.x - e.clientX;
    const dt = Math.max(e.timeStamp - arrasto.t, 1) / 1000;
    velocidade = velocidade * 0.6 + Math.max(-1500, Math.min(1500, dx / dt)) * 0.4;
    posicao += dx;
    arrasto.x = e.clientX;
    arrasto.t = e.timeStamp;
    desenhar();
  });
  const soltar = (e) => {
    if (arrasto?.id !== e.pointerId) return;
    if (e.timeStamp - arrasto.t > 80) velocidade = 0; // segurou parado antes de soltar
    arrasto = null;
    carrossel.classList.remove("arrastando");
  };
  carrossel.addEventListener("pointerup", soltar);
  carrossel.addEventListener("pointercancel", soltar);
  carrossel.addEventListener("dragstart", (e) => e.preventDefault());

  botao.addEventListener("click", () => { pausado = !pausado; rotular(); });
  menosMovimento.addEventListener("change", (e) => { pausado = e.matches; rotular(); });

  new IntersectionObserver(([entrada]) => {
    visivel = entrada.isIntersecting;
    ligar();
  }).observe(carrossel);

  carrossel.classList.add("ativo");
  botao.hidden = false;
  rotular();
  clonar();
  medir();
  new ResizeObserver(medir).observe(carrossel);
})();
