// Monta a pasta publicar/, que é exatamente o que vai ao ar no Cloudflare Pages.
//
//   node ferramentas/montar.js            só monta (o `npm run publicar` usa assim)
//   node ferramentas/montar.js --vigiar   monta, liga o site em http://localhost:8787 e refaz a
//                                         pasta a cada arquivo salvo (é o `npm run dev`)
//
// Arquivo novo na raiz do projeto ou no painel fica de fora até entrar em DO_SITE.
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { cp, rm, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { build } from "esbuild";

const { values } = parseArgs({
  options: { vigiar: { type: "boolean" }, destino: { type: "string", default: "publicar" } }, // destino: para os testes
});
const DESTINO = values.destino;
const DO_SITE = [
  "index.html", "404.html", "css", "js",
  // As fotos e o fundo originais são pesados e ficam de fora: vão as cópias feitas por ferramentas/imagens.js
  "assets/fontes", "assets/leves", "assets/marca.svg",
  // Do painel, só o que a tela de entrada usa. O resto vai dentro do servidor (veja servidor/paginas.js).
  "painel/entrar.html", "painel/entrar.js", "painel/comum.js", "painel/painel.css",
];

// O que a Cloudflare entrega sem chamar o servidor
const DIRETO = ["/assets/*", "/css/*", "/js/*"];

async function montar() {
  for (const item of DO_SITE) await cp(item, `${DESTINO}/${item}`, { recursive: true });
  await writeFile(`${DESTINO}/_routes.json`, JSON.stringify({ version: 1, include: ["/*"], exclude: DIRETO }));
  // O Pages procura o servidor neste nome e não o entrega como arquivo
  await build({
    entryPoints: ["servidor/index.js"], outfile: `${DESTINO}/_worker.js`,
    bundle: true, format: "esm", target: "es2024", logLevel: "warning",
  });
}

// Começa do zero, para um arquivo apagado do projeto não continuar no ar
await rm(DESTINO, { recursive: true, force: true });
await montar();

if (values.vigiar) {
  let espera;
  const refazer = () => {
    clearTimeout(espera); // salvar costuma avisar várias vezes seguidas
    espera = setTimeout(() => montar().catch((erro) => console.error("Não deu para montar:", erro.message)), 200);
  };
  for (const item of ["index.html", "404.html", "css", "js", "assets", "painel", "servidor"]) watch(item, { recursive: true }, refazer);

  const site = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "pages", "dev", "--port", "8787"], { stdio: "inherit" });
  site.on("exit", (codigo) => process.exit(codigo ?? 0));
}
