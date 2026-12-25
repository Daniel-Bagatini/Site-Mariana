// Cria um convite de uso único para cadastrar um aparelho no painel. Vale 24 horas.
//
//   npm run convite                                      banco deste computador
//   npm run convite -- --site https://endereco-do-site   banco publicado na Cloudflare
//   ... --remover-acessos                                antes, tira o acesso de todos os aparelhos
//
// Quem abrir o link primeiro ganha acesso ao painel: mande só para a Mari.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { daquiA, resumir, sortearCodigo } from "../servidor/sessao.js";

const { values } = parseArgs({ options: { site: { type: "string" }, "remover-acessos": { type: "boolean", default: false } } });
const site = values.site ? new URL(values.site) : null;
if (site && site.protocol !== "https:") throw new Error("O endereço do site precisa começar com https://");

const codigo = sortearCodigo();
const sql = [
  ...(values["remover-acessos"] ? ["DELETE FROM sessoes", "DELETE FROM acessos", "DELETE FROM convites"] : []),
  `INSERT INTO convites (codigo_hash, expira_em) VALUES ('${await resumir(codigo)}', '${daquiA(24 * 60)}')`,
].join("; ");
execFileSync(process.execPath, [
  "node_modules/wrangler/bin/wrangler.js", "d1", "execute", "site-mariana", site ? "--remote" : "--local", "--yes", "--command", sql,
], { stdio: ["ignore", "ignore", "inherit"] });

// Depois do # o navegador não envia nada ao servidor: o convite não fica em registros
console.log(`\nConvite criado. Vale uma vez, por 24 horas:\n\n${site?.origin ?? "http://localhost:8787"}/painel/entrar#convite=${codigo}\n`);
