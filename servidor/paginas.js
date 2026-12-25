// Entrega as páginas do painel. Sem login, qualquer endereço em /painel leva à tela de entrada.
// Mesmo que alguém conseguisse os arquivos, eles não trazem dado nenhum: tudo vem da API, que
// confere o login de novo a cada chamada.
import { lerSessao } from "./sessao.js";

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

export async function servirPainel(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método não aceito.", { status: 405 });
  if (!ABERTOS.has(url.pathname) && !await lerSessao(env.BANCO, request)) {
    return new Response(null, { status: 302, headers: { ...CABECALHOS, location: "/painel/entrar" } });
  }
  const arquivo = await env.ARQUIVOS.fetch(request);
  const resposta = new Response(arquivo.body, arquivo);
  for (const [nome, valor] of Object.entries(CABECALHOS)) resposta.headers.set(nome, valor);
  return resposta;
}
