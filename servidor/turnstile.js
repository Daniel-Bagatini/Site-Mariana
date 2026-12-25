// Proteção contra robôs. Na dúvida (sem chave ou sem resposta), o pedido não passa.
import { ErroDoPedido } from "./validacao.js";

const ENDERECO = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function conferirTurnstile(env, resposta) {
  if (!env.TURNSTILE_SEGREDO) throw new Error("Falta configurar TURNSTILE_SEGREDO");
  let aprovado = false;
  if (typeof resposta === "string" && resposta.length > 0 && resposta.length <= 2048) {
    try {
      const r = await fetch(ENDERECO, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: env.TURNSTILE_SEGREDO, response: resposta }),
        signal: AbortSignal.timeout(8000),
      });
      aprovado = (await r.json()).success === true;
    } catch {
      throw new ErroDoPedido(503, "verificacao_fora_do_ar", "Não foi possível verificar o pedido. Tente de novo.");
    }
  }
  if (!aprovado) throw new ErroDoPedido(403, "verificacao_falhou", "Não foi possível verificar o pedido. Tente de novo.");
}
