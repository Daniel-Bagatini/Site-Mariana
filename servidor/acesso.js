// Entrada no painel por passkey (padrão WebAuthn).
//
// Entrar: o servidor sorteia um desafio, o aparelho pede a digital e assina o desafio com a chave
// secreta, e o servidor confere a assinatura com a chave pública. A chave secreta nunca sai do
// aparelho, e a passkey só funciona neste endereço, então um site falso não consegue usá-la.
//
// Cadastrar: só com um convite, criado pelo comando `npm run convite` ou por quem já está no painel.
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { COOKIE_APAGADO, criarSessao, daquiA, resumir, sortearCodigo } from "./sessao.js";
import { ErroDoPedido, lerJson, validarTexto } from "./validacao.js";

const MINUTOS_DO_DESAFIO = 5;
const MINUTOS_DO_CONVITE = 15;

// Mesma resposta para qualquer falha: não ajuda quem está tentando descobrir o motivo
const entradaNegada = () => new ErroDoPedido(401, "entrada_negada", "Não foi possível entrar com esta chave.");
const conviteInvalido = () => new ErroDoPedido(401, "convite_invalido", "Este convite não vale mais. Peça outro.");

const comCookie = (cookie) => Response.json({ ok: true }, { headers: { "set-cookie": cookie } });

// ---- Desafios ----
async function guardarDesafio(banco, desafio, uso) {
  await banco.batch([
    banco.prepare("DELETE FROM desafios WHERE expira_em <= ?").bind(daquiA(0)),
    banco.prepare("INSERT INTO desafios (desafio, uso, expira_em) VALUES (?, ?, ?)").bind(desafio, uso, daquiA(MINUTOS_DO_DESAFIO)),
  ]);
}
/** Confere e apaga em um comando só: o mesmo desafio nunca vale duas vezes. */
const gastarDesafio = (banco, uso) => async (desafio) =>
  Boolean(await banco.prepare("DELETE FROM desafios WHERE desafio = ? AND uso = ? AND expira_em > ? RETURNING 1 AS ok")
    .bind(desafio, uso, daquiA(0)).first());

// ---- Entrar ----
export async function opcoesParaEntrar({ banco, url }) {
  const opcoes = await generateAuthenticationOptions({ rpID: url.hostname, userVerification: "required" });
  await guardarDesafio(banco, opcoes.challenge, "entrar");
  return opcoes;
}

export async function entrar({ banco, request, url }) {
  const { resposta } = await lerJson(request);
  const acesso = typeof resposta?.id === "string"
    && await banco.prepare("SELECT * FROM acessos WHERE credencial = ?").bind(resposta.id).first();
  if (!acesso) throw entradaNegada();

  let conferida;
  try {
    conferida = await verifyAuthenticationResponse({
      response: resposta,
      expectedChallenge: gastarDesafio(banco, "entrar"),
      expectedOrigin: url.origin,
      expectedRPID: url.hostname,
      requireUserVerification: true,
      credential: {
        id: acesso.credencial,
        publicKey: isoBase64URL.toBuffer(acesso.chave_publica),
        counter: acesso.contador,
      },
    });
  } catch {
    throw entradaNegada();
  }
  if (!conferida.verified) throw entradaNegada();

  await banco.prepare("UPDATE acessos SET contador = ?, usado_em = ? WHERE id = ?")
    .bind(conferida.authenticationInfo.newCounter, daquiA(0), acesso.id).run();
  return comCookie(await criarSessao(banco, acesso.id));
}

export async function sair({ banco, sessao }) {
  await banco.prepare("DELETE FROM sessoes WHERE codigo_hash = ?").bind(sessao.codigo_hash).run();
  return comCookie(COOKIE_APAGADO);
}

// ---- Cadastrar um aparelho ----
const resumoDoConvite = (convite) => resumir(typeof convite === "string" ? convite.slice(0, 100) : "");

export async function opcoesParaCadastrar({ banco, request, url }) {
  const { convite } = await lerJson(request);
  const valido = await banco.prepare("SELECT 1 FROM convites WHERE codigo_hash = ? AND expira_em > ?")
    .bind(await resumoDoConvite(convite), daquiA(0)).first();
  if (!valido) throw conviteInvalido();

  const { results } = await banco.prepare("SELECT credencial FROM acessos").all();
  const opcoes = await generateRegistrationOptions({
    rpName: "Painel da Mari",
    rpID: url.hostname,
    userName: "Mari",
    userID: new TextEncoder().encode("mari"), // sempre igual: existe uma conta só
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: results.map((a) => ({ id: a.credencial })), // evita cadastrar o mesmo aparelho de novo
  });
  await guardarDesafio(banco, opcoes.challenge, "cadastrar");
  return opcoes;
}

export async function cadastrar({ banco, request, url }) {
  const { convite, nome, resposta } = await lerJson(request);
  const nomeDoAparelho = validarTexto(nome, "Nome do aparelho", 2, 40);
  let conferida;
  try {
    conferida = await verifyRegistrationResponse({
      response: resposta,
      expectedChallenge: gastarDesafio(banco, "cadastrar"),
      expectedOrigin: url.origin,
      expectedRPID: url.hostname,
      requireUserVerification: true,
    });
  } catch {
    conferida = null;
  }
  if (!conferida?.verified) throw new ErroDoPedido(400, "cadastro_falhou", "Não foi possível cadastrar este aparelho. Tente de novo.");

  // O convite é gasto por último, para uma tentativa que falhou não o desperdiçar
  const gasto = await banco.prepare("DELETE FROM convites WHERE codigo_hash = ? AND expira_em > ? RETURNING 1 AS ok")
    .bind(await resumoDoConvite(convite), daquiA(0)).first();
  if (!gasto) throw conviteInvalido();

  const { id, publicKey, counter } = conferida.registrationInfo.credential;
  const { meta } = await banco.prepare("INSERT INTO acessos (credencial, chave_publica, contador, nome) VALUES (?, ?, ?, ?)")
    .bind(id, isoBase64URL.fromBuffer(publicKey), counter, nomeDoAparelho).run();
  return comCookie(await criarSessao(banco, meta.last_row_id));
}

// ---- Aparelhos, vistos de dentro do painel ----
export async function criarConvite({ banco }) {
  const codigo = sortearCodigo();
  await banco.batch([
    banco.prepare("DELETE FROM convites WHERE expira_em <= ?").bind(daquiA(0)),
    banco.prepare("INSERT INTO convites (codigo_hash, expira_em) VALUES (?, ?)").bind(await resumir(codigo), daquiA(MINUTOS_DO_CONVITE)),
  ]);
  return { codigo, minutos: MINUTOS_DO_CONVITE };
}

export async function listarAcessos({ banco, sessao }) {
  const { results } = await banco.prepare("SELECT id, nome, criado_em, usado_em FROM acessos ORDER BY id").all();
  return {
    acessos: results.map((a) => ({
      id: a.id, nome: a.nome, criadoEm: a.criado_em, usadoEm: a.usado_em, emUso: a.id === sessao.acesso_id,
    })),
  };
}

/** Celular perdido: a chave dele deixa de valer e o painel aberto nele cai na hora. */
export async function apagarAcesso({ banco, id }) {
  // O último acesso fica: sem nenhum, a Mari se trancaria do lado de fora
  const { meta } = await banco.prepare("DELETE FROM acessos WHERE id = ? AND (SELECT COUNT(*) FROM acessos) > 1").bind(id).run();
  if (!meta.changes) {
    throw new ErroDoPedido(409, "ultimo_acesso", "Este é o único aparelho com acesso. Adicione outro antes de remover.");
  }
  return { ok: true };
}
