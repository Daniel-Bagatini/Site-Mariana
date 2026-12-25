// Limite de tentativas por endereço de internet (IP). A contagem fica no banco porque o servidor
// não tem memória entre uma chamada e outra, e a ferramenta pronta da Cloudflare não existe no Pages.
import { daquiA, resumir } from "./sessao.js";
import { ErroDoPedido } from "./validacao.js";

/**
 * O IP que conta como "uma pessoa". No IPv6 cada casa recebe uma faixa enorme de endereços e poderia
 * trocar a cada tentativa, então vale só a primeira metade, que identifica a casa.
 */
export function origemDaChamada(ip) {
  if (!ip.includes(":")) return ip;
  // "::" abrevia uma sequência de zeros: "2001:db8::1" é "2001:db8:0:0:0:0:0:1"
  const [inicio, fim = ""] = ip.split("::").map((parte) => parte.split(":").filter(Boolean));
  const zeros = Array(Math.max(0, 8 - inicio.length - fim.length)).fill("0");
  return [...inicio, ...zeros, ...fim].slice(0, 4).join(":");
}

/**
 * Deixa passar até `maximo` chamadas em `minutos`, contados da primeira. O limite é folgado porque,
 * na internet do celular, várias clientes podem sair pelo mesmo IP.
 */
export async function limitarTentativas({ banco, env, request }, acao, maximo, minutos) {
  const origem = origemDaChamada(request.headers.get("cf-connecting-ip") ?? "");
  // O segredo entra no resumo para ninguém descobrir o IP testando todos os possíveis
  const chave = await resumir(`${env.TURNSTILE_SEGREDO}|${acao}|${origem}`);
  const [, contagem] = await banco.batch([
    banco.prepare("DELETE FROM tentativas WHERE expira_em <= ?").bind(daquiA(0)),
    // Um comando só, para chamadas simultâneas não passarem da conta. No limite, nada é gravado
    // e nada volta.
    banco.prepare(
      `INSERT INTO tentativas (chave, total, expira_em) VALUES (?, 1, ?)
       ON CONFLICT (chave) DO UPDATE SET total = total + 1 WHERE total < ?
       RETURNING total`,
    ).bind(chave, daquiA(minutos), maximo),
  ]);
  if (!contagem.results.length) {
    throw new ErroDoPedido(429, "muitas_tentativas", "Muitas tentativas seguidas. Espere um pouco e tente de novo.");
  }
}
