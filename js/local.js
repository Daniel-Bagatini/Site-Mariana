// Mapa e Street View da seção "Como chegar". Os dois são pesados, então só carregam quando a
// cliente chega perto deles: quem abre o site só para ver as fotos não gasta internet com isso.
// (O loading="lazy" do navegador carregaria cedo demais, ainda com a cliente na agenda.)
//
// O truque: no index.html o endereço de cada quadro está em data-src, que o navegador ignora.
// Copiar esse valor para src é o que faz o quadro carregar.
(() => {
  const PERTO = "400px"; // distância da tela em que começam a carregar

  // Avisa quando um quadro entra na área da tela, aumentada em PERTO para cada lado.
  // É mais leve do que conferir a posição a cada rolagem.
  const observador = new IntersectionObserver((entradas) => {
    for (const { isIntersecting, target } of entradas) {
      if (!isIntersecting) continue;
      target.src = target.dataset.src;
      observador.unobserve(target); // já carregou: não precisa mais vigiar
    }
  }, { rootMargin: PERTO });

  for (const quadro of document.querySelectorAll(".local iframe")) observador.observe(quadro);
})();
