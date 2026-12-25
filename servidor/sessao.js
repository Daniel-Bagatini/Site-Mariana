// Sessão: o que mantém a Mari dentro do painel depois de entrar.
// O navegador guarda um código sorteado em um cookie; o banco guarda só o resumo dele.
import { ErroDoPedido } from "./validacao.js";

// "__Host-" faz o navegador exigir HTTPS e prender o cookie a este endereço
const COOKIE = "__Host-sessao";
const DIAS = 30;

/** SHA-256 em texto. Caminho só de ida: do resumo não se volta ao código. */
export async function resumir(codigo) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codigo));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 256 bits sorteados: impossível de adivinhar por tentativa. */
export function sortearCodigo() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Data no formato do banco, daqui a tantos minutos. */
export const daquiA = (minutos) => `${new Date(Date.now() + minutos * 60_000).toISOString().slice(0, 19)}Z`;

// HttpOnly: nenhum script lê o cookie. SameSite: outro site não o usa para enviar alterações.
const cookie = (valor, segundos) => `${COOKIE}=${valor}; Path=/; Max-Age=${segundos}; Secure; HttpOnly; SameSite=Lax`;
export const COOKIE_APAGADO = cookie("", 0);

export async function criarSessao(banco, acessoId) {
  const codigo = sortearCodigo();
  await banco.batch([
    banco.prepare("DELETE FROM sessoes WHERE expira_em <= ?").bind(daquiA(0)),
    banco.prepare("INSERT INTO sessoes (codigo_hash, acesso_id, expira_em) VALUES (?, ?, ?)")
      .bind(await resumir(codigo), acessoId, daquiA(DIAS * 24 * 60)),
  ]);
  return cookie(codigo, DIAS * 24 * 60 * 60);
}

/** Devolve a sessão válida deste pedido, ou null. */
export async function lerSessao(banco, request) {
  const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
  const codigo = cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!codigo) return null;
  return banco.prepare("SELECT codigo_hash, acesso_id FROM sessoes WHERE codigo_hash = ? AND expira_em > ?")
    .bind(await resumir(codigo), daquiA(0)).first();
}

/** Bloqueia alterações disparadas por outro site com o cookie da Mari (CSRF). */
export function conferirOrigem(request, url) {
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin) {
    throw new ErroDoPedido(403, "origem_invalida", "Pedido recusado.");
  }
}

export async function exigirMari({ banco, request, url }) {
  conferirOrigem(request, url);
  const sessao = await lerSessao(banco, request);
  if (!sessao) throw new ErroDoPedido(401, "sem_acesso", "Entre para continuar.");
  return sessao;
}
