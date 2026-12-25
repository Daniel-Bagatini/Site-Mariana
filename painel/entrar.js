// Tela de entrada: usa a passkey do aparelho ou, com um convite no endereço, cadastra uma nova.
// Quem decide se entra é o servidor (servidor/acesso.js).
import { chamarApi } from "./comum.js";

const parte = (nome) => document.querySelector(`[data-${nome}]`);
const aviso = parte("aviso");
const convite = new URLSearchParams(location.hash.slice(1)).get("convite");

// ---- O navegador trabalha com bytes e a API com texto: estas funções convertem ----
const paraBytes = (texto) =>
  Uint8Array.from(atob(texto.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const paraTexto = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function empacotar(chave, campos) {
  return {
    id: chave.id, rawId: chave.id, type: chave.type,
    clientExtensionResults: chave.getClientExtensionResults(),
    response: Object.fromEntries(campos.filter((c) => chave.response[c]).map((c) => [c, paraTexto(chave.response[c])])),
  };
}

async function entrar() {
  const opcoes = await chamarApi("POST", "acesso/entrar/opcoes");
  const chave = await navigator.credentials.get({ publicKey: { ...opcoes, challenge: paraBytes(opcoes.challenge) } });
  await chamarApi("POST", "acesso/entrar", {
    resposta: empacotar(chave, ["clientDataJSON", "authenticatorData", "signature", "userHandle"]),
  });
}

async function cadastrar(nome) {
  const opcoes = await chamarApi("POST", "acesso/cadastrar/opcoes", { convite });
  const chave = await navigator.credentials.create({
    publicKey: {
      ...opcoes,
      challenge: paraBytes(opcoes.challenge),
      user: { ...opcoes.user, id: paraBytes(opcoes.user.id) },
      excludeCredentials: opcoes.excludeCredentials.map((c) => ({ ...c, id: paraBytes(c.id) })),
    },
  });
  await chamarApi("POST", "acesso/cadastrar", {
    convite, nome, resposta: empacotar(chave, ["clientDataJSON", "attestationObject"]),
  });
}

function explicar(erro) {
  if (erro.name === "NotAllowedError") return "A entrada foi cancelada ou demorou demais. Tente de novo.";
  if (erro.name === "InvalidStateError") return "Este aparelho já está cadastrado. Abra o painel sem o convite e toque em Entrar.";
  if (erro.codigo) return erro.message;
  return "Este navegador não conseguiu usar o bloqueio de tela. Tente pelo Chrome.";
}

function ligar(formulario, acao) {
  formulario.hidden = false;
  formulario.addEventListener("submit", async (e) => {
    e.preventDefault();
    const botao = formulario.querySelector("button");
    botao.disabled = true;
    aviso.textContent = "";
    try {
      await acao();
      location.replace("/painel/"); // replace: o endereço com o convite não fica no histórico
    } catch (erro) {
      aviso.textContent = explicar(erro);
      botao.disabled = false;
    }
  });
}

if (!window.PublicKeyCredential) {
  aviso.textContent = "Este navegador não tem suporte à entrada pelo bloqueio de tela. Tente pelo Chrome.";
} else if (convite) {
  const formulario = parte("cadastrar");
  ligar(formulario, () => cadastrar(formulario.elements.nome.value));
} else {
  ligar(parte("entrar"), entrar);
}
