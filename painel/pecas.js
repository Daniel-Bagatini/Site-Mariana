// Peças usadas pelas abas do painel: datas, dinheiro, botões, formulários e janelas.
//
// As abas quase não criam elementos direto: usam botao(), campo(), formulario() e abrirJanela(). Assim, o
// que vale para todos (travar o botão durante o envio, mostrar o erro) está escrito em um lugar só.
import { chamarApi, criar } from "./comum.js";

/** parte("aviso") acha no HTML o elemento marcado com data-aviso. */
export const parte = (nome) => document.querySelector(`[data-${nome}]`);
const aviso = parte("aviso");
export const janela = parte("janela");

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

// ---- Datas: texto "AAAA-MM-DD", como na API ----
// Nesse formato, comparar como texto já dá a ordem certa: "2026-12-09" < "2026-12-25".
// O UTC é só para fazer conta com dias, sem o fuso do aparelho empurrar a data para o dia vizinho.
const emUTC = (data) => new Date(`${data}T00:00:00Z`);
/** `n` pode ser negativo. 86.400.000 é quantos milissegundos tem um dia. */
export const somarDias = (data, n) => new Date(+emUTC(data) + n * 86_400_000).toISOString().slice(0, 10);
/** 0 é domingo, 6 é sábado. */
export const diaDaSemana = (data) => emUTC(data).getUTCDay();
/** "2026-12-01" vira "1º de dezembro". */
export function diaDoMes(data) {
  const [, m, d] = data.split("-").map(Number);
  return `${d === 1 ? "1º" : d} de ${MESES[m - 1]}`;
}
export const diaPorExtenso = (data) => `${DIAS[diaDaSemana(data)]}, ${diaDoMes(data)}`;
export const iniciarMaiuscula = (texto) => texto[0].toUpperCase() + texto.slice(1);
/** "09:30" vira "9:30". */
export const semZero = (hora) => hora.replace(/^0/, "");
/** Hoje em São Paulo, mesmo que o aparelho esteja em outro fuso. */
export const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

// ---- Peças de tela ----
/** Chama a API do painel. Se o login venceu, leva para a tela de entrada. */
export async function api(metodo, caminho, corpo) {
  try {
    return await chamarApi(metodo, `painel/${caminho}`, corpo);
  } catch (erro) {
    if (erro.codigo === "sem_acesso") location.replace("/painel/entrar"); // sessão vencida ou cancelada
    throw erro;
  }
}

let sumir; // o relógio do aviso atual, para um aviso novo não ser apagado pelo tempo do anterior
/** Faixa verde no pé da tela, por 6 segundos. */
export function avisar(texto) {
  aviso.textContent = texto;
  clearTimeout(sumir);
  sumir = setTimeout(() => { aviso.textContent = ""; }, 6000);
}

/** Botão que fica travado enquanto a ação roda e mostra o erro, se houver. */
export function botao(texto, classe, acao) {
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

/**
 * Campo com o rótulo junto. `atributos` são os do próprio HTML (name, type, required...), e dois deles
 * mudam o tipo do campo: `opcoes`, uma lista de [valor, texto], cria uma lista de escolha; `rows` cria uma
 * caixa de texto com várias linhas.
 */
export function campo(rotulo, atributos) {
  const { opcoes, ...resto } = atributos;
  const label = criar("label", resto.type === "checkbox" ? "marcar" : "");
  const entrada = criar(opcoes ? "select" : resto.rows ? "textarea" : "input");
  for (const [valor, texto] of opcoes ?? []) entrada.append(new Option(texto, valor));
  Object.assign(entrada, resto);
  if (resto.type === "checkbox") label.append(entrada, rotulo);
  else label.append(rotulo, entrada);
  return label;
}

/** Escolha entre poucas opções, lado a lado. `aoTrocar` recebe o valor escolhido. */
export function escolha(rotulo, nome, opcoes, atual, aoTrocar) {
  const grupo = criar("fieldset", "escolha");
  grupo.append(criar("legend", "", rotulo));
  for (const [valor, texto] of opcoes) {
    const label = criar("label");
    const radio = criar("input");
    Object.assign(radio, { type: "radio", name: nome, value: valor, checked: valor === atual });
    radio.addEventListener("change", () => aoTrocar(valor));
    label.append(radio, criar("span", "", texto));
    grupo.append(label);
  }
  return grupo;
}

/**
 * Formulário simples. `enviar` recebe os campos por nome (c.nome.value, c.data.value). Se ela lançar um
 * erro, a mensagem aparece junto do botão e o que foi digitado continua ali.
 */
export function formulario(partes, textoDoBotao, enviar) {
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

/** Existe uma janela só (o <dialog> do index.html); abrir outra troca o conteúdo. */
export function abrirJanela(titulo, ...partes) {
  const h = criar("h2", "", titulo);
  h.id = "janela-titulo";
  janela.replaceChildren(h, ...partes);
  janela.showModal();
}
export const fecharJanela = () => janela.close();

/** Pergunta antes de fazer algo que não tem volta. `acao` só roda se ela confirmar. */
export function confirmar(titulo, texto, textoDoBotao, acao) {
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

// ---- Dinheiro: centavos na API, reais na tela ----
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const emReais = (centavos) => moeda.format(centavos / 100);
/** Para preencher um campo: 4550 vira "45,50". Vazio continua vazio. */
export const paraCampo = (centavos) => (centavos === null || centavos === undefined ? "" : (centavos / 100).toFixed(2).replace(".", ","));

/** "45", "45,5", "R$ 1.234,50" e "45.50" viram centavos. Vazio vira null. */
export function lerReais(texto) {
  let limpo = texto.replace(/R\$|\s/g, "");
  if (!limpo) return null;
  // Com vírgula, ou com ponto antes de três números ("1.200"), o ponto só separa os milhares
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpo)) limpo = limpo.replaceAll(".", "");
  limpo = limpo.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) throw new Error("Escreva o valor assim: 45,50");
  return Math.round(Number(limpo) * 100);
}
/** Campo de dinheiro. É de texto, e não de número, para aceitar vírgula; o celular abre o teclado numérico. */
export const campoDeReais = (rotulo, atributos) =>
  campo(rotulo, { type: "text", inputMode: "decimal", autocomplete: "off", maxLength: 14, placeholder: "0,00", ...atributos });

// ---- Folgas ----
/** Folga do dia todo é guardada como 0:00 às 24:00. */
export const diaInteiro = (f) => f.inicio === "00:00" && f.fim === "24:00";
export const descreverFolga = (f) => (diaInteiro(f) ? "Folga o dia todo" : `Folga das ${semZero(f.inicio)} às ${semZero(f.fim)}`);
