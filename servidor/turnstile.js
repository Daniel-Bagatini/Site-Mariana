// Proteção contra robôs. Na dúvida (sem chave ou sem resposta), o pedido não passa.
import { ErroDoPedido } from "./validacao.js";

const ENDERECO = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const foraDoAr = () => new ErroDoPedido(503, "verificacao_fora_do_ar",
  "O envio de pedidos está com um problema agora. Chame a Mari no WhatsApp ou tente mais tarde.");

export async function conferirTurnstile(env, resposta) {
  if (!env.TURNSTILE_SEGREDO) throw new Error("Falta configurar TURNSTILE_SEGREDO");
  let motivos = ["sem-codigo"];
  if (typeof resposta === "string" && resposta.length > 0 && resposta.length <= 2048) {
    let resultado;
    try {
      const r = await fetch(ENDERECO, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: env.TURNSTILE_SEGREDO, response: resposta }),
        signal: AbortSignal.timeout(8000),
      });
      resultado = await r.json();
    } catch (erro) {
      console.error("Turnstile sem resposta:", erro);
      throw foraDoAr();
    }
    if (resultado.success === true) return;
    motivos = resultado["error-codes"] ?? [];
  }
  // Aparece em `npx wrangler pages deployment tail`. São só códigos, sem nada da cliente.
  console.warn("Turnstile recusou:", motivos.join(", "));
  // Chave secreta errada: a culpa é do site, e tentar de novo não adianta. Conserto: npm run turnstile
  if (motivos.some((m) => m.endsWith("-input-secret"))) {
    console.error("TURNSTILE_SEGREDO não é a chave do widget. Rode: npm run turnstile");
    throw foraDoAr();
  }
  // O código vale 5 minutos e um envio só. O site pede outro sozinho e reenvia.
  if (motivos.includes("timeout-or-duplicate")) {
    throw new ErroDoPedido(403, "verificacao_vencida", "A verificação venceu. Tente de novo.");
  }
  throw new ErroDoPedido(403, "verificacao_falhou", "Não foi possível verificar o pedido. Tente de novo.");
}
