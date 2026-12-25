// Copia a chave secreta do Turnstile para o site publicado, sem passar pela tela nem pela área de
// transferência: uma letra a menos na hora de colar faz o site recusar todos os pedidos.
//
//   npm run turnstile
//
// Só passa a valer na próxima publicação (npm run publicar).
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const wrangler = (argumentos, opcoes) => execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...argumentos], {
  encoding: "utf8", env: { ...process.env, WRANGLER_HIDE_BANNER: "true" }, ...opcoes,
});

const [, chaveDoSite] = /"TURNSTILE_CHAVE_DO_SITE":\s*"([^"]+)"/.exec(await readFile("wrangler.jsonc", "utf8")) ?? [];
if (!chaveDoSite) throw new Error("Falta TURNSTILE_CHAVE_DO_SITE no wrangler.jsonc");

const { secret } = JSON.parse(wrangler(["turnstile", "widget", "get", chaveDoSite, "--json"], { stdio: ["ignore", "pipe", "inherit"] }));

// Com um código inventado, a Cloudflare sempre recusa. O que interessa é ela não reclamar da chave.
const resposta = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret, response: "teste" }),
});
const motivos = (await resposta.json())["error-codes"] ?? [];
if (!secret || motivos.some((m) => m.endsWith("-input-secret"))) throw new Error("A Cloudflare não reconheceu a chave do widget.");

wrangler(["pages", "secret", "put", "TURNSTILE_SEGREDO"], { input: secret, stdio: ["pipe", "inherit", "inherit"] });
console.log("\nChave conferida e guardada. Agora rode: npm run publicar");
