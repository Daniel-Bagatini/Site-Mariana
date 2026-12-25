// Acesso ao painel. O login (passkey) entra na etapa do painel; até lá ninguém consegue criar sessão.
import { ErroDoPedido } from "./validacao.js";

const COOKIE = "__Host-sessao";

export async function resumir(codigo) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codigo));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function exigirMari({ banco, request, url }) {
  // Bloqueia alterações disparadas por outro site com o cookie da Mari
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin) {
    throw new ErroDoPedido(403, "origem_invalida", "Pedido recusado.");
  }
  const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
  const codigo = cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const sessao = codigo && await banco
    .prepare("SELECT 1 FROM sessoes WHERE codigo_hash = ? AND expira_em > strftime('%Y-%m-%dT%H:%M:%SZ', 'now')")
    .bind(await resumir(codigo)).first();
  if (!sessao) throw new ErroDoPedido(401, "sem_acesso", "Entre para continuar.");
}
