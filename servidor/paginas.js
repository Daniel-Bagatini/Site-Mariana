// Entrega as páginas. As do painel são fechadas: sem login, qualquer endereço em /painel leva à tela de entrada.
// Mesmo que alguém conseguisse os arquivos, eles não trazem dado nenhum: tudo vem da API, que
// confere o login de novo a cada chamada.
//
// Os arquivos fechados vão dentro do programa do servidor, e não na pasta pública. Assim nenhum
// endereço disfarçado, como "/assets/..%2Fpainel/painel.js", chega a eles sem passar por aqui.
import paginaDoPainel from "../painel/index.html" with { type: "text" };
import scriptDoPainel from "../painel/painel.js" with { type: "text" };
import scriptDoCalendario from "../painel/calendario.js" with { type: "text" };
import scriptDasPecas from "../painel/pecas.js" with { type: "text" };
import scriptDoResumo from "../painel/resumo.js" with { type: "text" };
import { lerSessao } from "./sessao.js";

const FECHADOS = {
  "/painel/": [paginaDoPainel, "text/html; charset=utf-8"],
  "/painel/painel.js": [scriptDoPainel, "text/javascript; charset=utf-8"],
  "/painel/calendario.js": [scriptDoCalendario, "text/javascript; charset=utf-8"],
  "/painel/pecas.js": [scriptDasPecas, "text/javascript; charset=utf-8"],
  "/painel/resumo.js": [scriptDoResumo, "text/javascript; charset=utf-8"],
};
// Estes ficam na pasta pública: a tela de entrada precisa deles antes do login
const ABERTOS = new Set(["/painel/entrar", "/painel/entrar.js", "/painel/comum.js", "/painel/painel.css"]);

const CABECALHOS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow", // fora do Google
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  // Só roda script deste site, e nenhum outro site pode mostrar o painel dentro dele
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; "
    + "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

/** Fora do painel, a única página é a inicial. Lista curta de propósito: o resto dá "não encontrado". */
export function servirSite(request, env, url) {
  if (url.pathname === "/" || url.pathname === "/index.html") return env.ASSETS.fetch(request);
  // Endereço que não existe: a Cloudflare responde com o 404.html
  return env.ASSETS.fetch(new URL("/nao-encontrado", url));
}

export async function servirPainel(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método não aceito.", { status: 405 });
  const irPara = (location) => new Response(null, { status: 302, headers: { ...CABECALHOS, location } });

  let resposta;
  if (ABERTOS.has(url.pathname)) {
    const arquivo = await env.ASSETS.fetch(request);
    resposta = new Response(arquivo.body, arquivo);
  } else {
    if (!await lerSessao(env.BANCO, request)) return irPara("/painel/entrar");
    if (!Object.hasOwn(FECHADOS, url.pathname)) return irPara("/painel/");
    const [conteudo, tipo] = FECHADOS[url.pathname];
    resposta = new Response(conteudo, { headers: { "content-type": tipo } });
  }
  for (const [nome, valor] of Object.entries(CABECALHOS)) resposta.headers.set(nome, valor);
  return resposta;
}
