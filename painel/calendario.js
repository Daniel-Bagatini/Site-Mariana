// Calendário do mês, usado nas abas Agenda e Resumo. Só desenha: cada aba diz o que marcar em cada
// dia e o que fazer quando a Mari toca.
//
// Uso: a aba chama criarCalendario(), que devolve o elemento pronto, e marcarEscolha() sempre que o dia
// escolhido muda. As cores de cada tipo de marca estão em painel.css (procure por ".marca").
import { criar } from "./comum.js";
import { botao, DIAS, diaDaSemana, diaInteiro, diaPorExtenso, hoje, iniciarMaiuscula, MESES, semZero, somarDias } from "./pecas.js";

// ---- Contas de mês: um mês é o seu primeiro dia, "2026-12-01" ----
export const primeiroDoMes = (data) => `${data.slice(0, 7)}-01`;
export const ultimoDoMes = (data) => somarDias(mudarMes(data, 1), -1);
/** `passo` 1 é o mês seguinte; -1, o anterior. Passar de dezembro muda o ano sozinho. */
export function mudarMes(data, passo) {
  const [a, m] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + passo, 1)).toISOString().slice(0, 10);
}

// ---- O que se marca em cada dia ----
// Cada tipo: o nome na legenda, o que se lê em voz alta (um, vários) e o texto na célula
const TIPOS = {
  folga: ["Folga", "folga", "folgas", (f) => (diaInteiro(f) ? "Folga" : `Folga ${semZero(f.inicio)}`)],
  confirmado: ["Confirmado", "cliente confirmada", "clientes confirmadas", (a) => a.cliente.split(" ")[0]],
  pendente: ["Sem resposta", "pedido sem resposta", "pedidos sem resposta", (a) => a.cliente.split(" ")[0]],
  "por-fora": ["Ganho por fora", "ganho por fora", "ganhos por fora", (g) => g.servico],
  despesa: ["Despesa", "despesa", "despesas", (d) => d.descricao],
};
export const marcasDeFolgas = (folgas) => folgas.map((item) => ({ tipo: "folga", item }));
export const marcasDeClientes = (agendamentos) => agendamentos.map((item) => ({ tipo: item.situacao, item }));

/**
 * `marcas` é uma lista de { tipo, item }, na ordem em que devem aparecer; o `item` precisa ter `data`.
 * `legenda` são os tipos que a aba usa.
 */
export function criarCalendario({ mes, marcas, legenda, aoTrocarMes, aoTocar }) {
  const topo = criar("div", "semana");
  const [antes, depois] = [
    botao("‹", "seta", () => aoTrocarMes(mudarMes(mes, -1))), botao("›", "seta", () => aoTrocarMes(mudarMes(mes, 1))),
  ];
  antes.setAttribute("aria-label", "Mês anterior");
  depois.setAttribute("aria-label", "Próximo mês");
  const [ano, m] = mes.split("-").map(Number);
  topo.append(antes, criar("h2", "", `${iniciarMaiuscula(MESES[m - 1])} de ${ano}`), depois);

  const grade = criar("div", "calendario-grade");
  for (const nome of DIAS) {
    const sigla = criar("span", "calendario-sigla", nome.slice(0, 3));
    sigla.setAttribute("aria-hidden", "true");
    grade.append(sigla);
  }
  const fim = ultimoDoMes(mes);
  for (let data = mes; data <= fim; data = somarDias(data, 1)) {
    grade.append(criarDia(data, marcas.filter((x) => x.item.data === data), aoTocar));
  }
  // Empurra o dia 1º até a coluna certa; os outros vêm em seguida e quebram a linha sozinhos
  grade.querySelector("[data-data]").style.gridColumnStart = diaDaSemana(mes) + 1;

  const nomes = criar("p", "legenda");
  nomes.append(...legenda.map((tipo) => criar("span", `marca ${tipo}`, TIPOS[tipo][0])));
  const calendario = criar("div", "calendario");
  calendario.append(topo, grade, nomes);
  return calendario;
}

/** O quadradinho de um dia. É um <button>, então funciona também pelo teclado. */
function criarDia(data, marcas, aoTocar) {
  const celula = criar("button", data === hoje() ? "calendario-dia hoje" : "calendario-dia");
  celula.type = "button";
  celula.dataset.data = data;
  celula.append(criar("span", "numero", Number(data.slice(8))));
  // Cabem três linhas: se houver mais, a terceira diz quantas faltam
  const visiveis = marcas.length > 3 ? marcas.slice(0, 2) : marcas;
  celula.append(...visiveis.map(({ tipo, item }) => criar("span", `marca ${tipo}`, TIPOS[tipo][3](item))));
  if (marcas.length > 3) celula.append(criar("span", "marca mais", `+${marcas.length - 2}`));

  // Para quem usa leitor de tela: "quinta-feira, 10 de dezembro, 2 clientes confirmadas"
  const contagem = Object.entries(TIPOS).map(([tipo, [, um, varios]]) => {
    const n = marcas.filter((x) => x.tipo === tipo).length;
    return n && `${n} ${n === 1 ? um : varios}`;
  }).filter(Boolean);
  celula.setAttribute("aria-label", [diaPorExtenso(data) + (data === hoje() ? " (hoje)" : ""), ...contagem].join(", "));
  celula.addEventListener("click", () => aoTocar(data));
  return celula;
}

/** Pinta de `de` até `ate`. Com algo aberto o calendário encolhe, para os detalhes caberem na mesma tela. */
export function marcarEscolha(calendario, { de, ate = de } = {}, compacto = Boolean(de)) {
  calendario.classList.toggle("compacto", compacto);
  for (const celula of calendario.querySelectorAll("[data-data]")) {
    const { data } = celula.dataset;
    celula.setAttribute("aria-pressed", String(Boolean(de) && data >= de && data <= ate));
  }
}

/** Leva o calendário para o alto da tela, para os detalhes do dia aparecerem logo abaixo. */
export function rolarAte(calendario) {
  const calma = matchMedia("(prefers-reduced-motion: reduce)").matches;
  calendario.scrollIntoView({ behavior: calma ? "auto" : "smooth" });
}
