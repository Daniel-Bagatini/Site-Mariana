// Confere tudo o que chega de fora. Cada função devolve o valor limpo ou lança ErroDoPedido.
export class ErroDoPedido extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
export const invalido = (mensagem) => new ErroDoPedido(400, "dados_invalidos", mensagem);

const TAMANHO_MAXIMO = 10_000;

export async function lerJson(request) {
  // Exigir JSON também impede que um formulário de outro site envie o pedido
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
    throw new ErroDoPedido(415, "formato_invalido", "Envie os dados em JSON.");
  }
  if (Number(request.headers.get("content-length")) > TAMANHO_MAXIMO) {
    throw new ErroDoPedido(413, "grande_demais", "Pedido grande demais.");
  }
  const texto = await request.text();
  if (texto.length > TAMANHO_MAXIMO) throw new ErroDoPedido(413, "grande_demais", "Pedido grande demais.");
  let corpo;
  try {
    corpo = JSON.parse(texto);
  } catch {
    throw invalido("Os dados enviados não puderam ser lidos.");
  }
  if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) {
    throw invalido("Os dados enviados não puderam ser lidos.");
  }
  return corpo;
}

export function validarTexto(valor, campo, minimo, maximo) {
  const limpo = typeof valor === "string" ? valor.normalize("NFC").replace(/\s+/g, " ").trim() : "";
  // \p{C}: caracteres invisíveis e de controle
  if (limpo.length < minimo || limpo.length > maximo || /\p{C}/u.test(limpo)) {
    throw invalido(`${campo}: use de ${minimo} a ${maximo} caracteres.`);
  }
  return limpo;
}

/** Celular ou fixo do Brasil com DDD. Devolve só números, com o 55 na frente. */
export function validarTelefone(valor) {
  let numeros = typeof valor === "string" && valor.length <= 30 ? valor.replace(/\D/g, "") : "";
  if (numeros.length >= 12 && numeros.startsWith("55")) numeros = numeros.slice(2);
  if (!/^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(numeros)) {
    throw invalido("WhatsApp: informe o número com DDD.");
  }
  return `55${numeros}`;
}

export function validarData(valor, campo = "Data") {
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const d = new Date(`${valor}T00:00:00Z`);
    // Recusa datas que não existem, como 2027-02-30
    if (!Number.isNaN(+d) && d.toISOString().slice(0, 10) === valor) return valor;
  }
  throw invalido(`${campo} inválida.`);
}

/** "09:30" vira 570. `aceita24` permite "24:00" como fim do dia. */
export function validarHora(valor, campo = "Horário", aceita24 = false) {
  if (aceita24 && valor === "24:00") return 1440;
  const partes = typeof valor === "string" && /^([01]\d|2[0-3]):([0-5]\d)$/.exec(valor);
  if (!partes) throw invalido(`${campo} inválido.`);
  return Number(partes[1]) * 60 + Number(partes[2]);
}

export function validarInteiro(valor, campo, minimo, maximo) {
  if (!Number.isInteger(valor) || valor < minimo || valor > maximo) {
    throw invalido(`${campo}: use um número de ${minimo} a ${maximo}.`);
  }
  return valor;
}

export function validarListaDeServicos(valor) {
  const ok = Array.isArray(valor) && valor.length >= 1 && valor.length <= 10
    && valor.every((id) => Number.isSafeInteger(id) && id > 0)
    && new Set(valor).size === valor.length;
  if (!ok) throw invalido("Escolha pelo menos um serviço.");
  return valor;
}
