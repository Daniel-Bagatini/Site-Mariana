// Sobe a API de verdade (mesmo motor da Cloudflare) com um banco vazio em memória.
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { unstable_splitSqlQuery as separarSql } from "wrangler";
import { agoraEmSaoPaulo, diaDaSemana, somarDias } from "../servidor/horarios.js";
import { resumir } from "../servidor/sessao.js";

// Serviços 1, 2 e 3 com 30, 60 e 120 min; 10 min de intervalo; 9h às 18h com almoço das 12h às 13h
const DADOS = `
  UPDATE configuracao SET intervalo_min = 10;
  INSERT INTO servicos (nome, duracao_min) VALUES ('Curto', 30), ('Médio', 60), ('Longo', 120);
  INSERT INTO expediente VALUES (1, 540, 1080, 720, 780);`;

export const ORIGEM = "http://localhost";
const CODIGO = "codigo-de-teste";

// Junta a API e a biblioteca de passkeys em um arquivo só, como o Wrangler faz ao publicar
const { outputFiles: [{ text: programa }] } = await build({
  entryPoints: ["servidor/index.js"], bundle: true, format: "esm", target: "es2024", write: false,
});

export async function subirApi({ segredo = "segredo-de-teste", endereco } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [{ type: "ESModule", path: "index.js", contents: programa }],
    // No lugar dos arquivos do site: basta saber que o servidor deixou passar
    serviceBindings: { ASSETS: (request) => new Response(`arquivo ${new URL(request.url).pathname}`) },
    compatibilityDate: "2026-12-15",
    d1Databases: ["BANCO"],
    bindings: { ...(segredo && { TURNSTILE_SEGREDO: segredo }), ...(endereco && { ENDERECO: endereco }) },
    // Turnstile de mentira: só aprova a resposta "humano". Nada sai para a internet.
    outboundService: async (request) => {
      if (request.url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") return new Response("", { status: 500 });
      const { secret, response } = await request.json();
      if (secret !== "segredo-de-teste") return Response.json({ success: false, "error-codes": ["invalid-input-secret"] });
      if (response === "vencido") return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
      return Response.json({ success: response === "humano", "error-codes": response === "humano" ? [] : ["invalid-input-response"] });
    },
  }));
  const banco = await mf.getD1Database("BANCO");
  const rodarSql = async (sql) => {
    for (const comando of separarSql(sql)) await banco.prepare(comando).run();
  };
  const pasta = "banco/migracoes/";
  for (const arquivo of (await readdir(pasta)).sort()) await rodarSql(await readFile(pasta + arquivo, "utf8"));
  await rodarSql(DADOS);
  await rodarSql(`
    INSERT INTO acessos (id, credencial, chave_publica, contador, nome) VALUES (1, 'x', 'x', 0, 'Aparelho de teste');
    INSERT INTO sessoes VALUES ('${await resumir(CODIGO)}', 1, '2999-01-01T00:00:00Z');`);

  async function chamar(metodo, caminho, corpo, cabecalhos = {}) {
    const r = await mf.dispatchFetch(ORIGEM + caminho, {
      method: metodo,
      headers: { ...(corpo === undefined ? {} : { "content-type": "application/json" }), "cf-connecting-ip": novoIp(), ...cabecalhos },
      body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
    const texto = await r.text();
    return { status: r.status, texto, dados: JSON.parse(texto), cookie: r.headers.get("set-cookie") };
  }
  return {
    banco,
    chamar,
    pagina: (caminho, cookie = "", metodo = "GET") =>
      mf.dispatchFetch(ORIGEM + caminho, { method: metodo, headers: { cookie }, redirect: "manual" }),
    mari: (metodo, caminho, corpo) => chamar(metodo, `/api/painel${caminho}`, corpo, { cookie: `__Host-sessao=${CODIGO}`, origin: ORIGEM }),
    livres: async (servico, data) => (await chamar("GET", `/api/horarios?servico=${servico}`)).dados.dias[data] ?? [],
    limpar: () => banco.batch([banco.prepare("DELETE FROM agendamentos"), banco.prepare("DELETE FROM folgas"), banco.prepare("DELETE FROM despesas"), banco.prepare("DELETE FROM ganhos")]),
    fechar: () => mf.dispose(),
  };
}

/** Próxima segunda-feira a pelo menos 7 dias de hoje. */
export function segundaQueVem() {
  let data = somarDias(agoraEmSaoPaulo().data, 7);
  while (diaDaSemana(data) !== 1) data = somarDias(data, 1);
  return data;
}

// Cada chamada vem de uma internet diferente, para o limite de tentativas não atrapalhar os outros testes
let ip = 0;
const novoIp = () => `10.${(ip += 1) >> 16}.${(ip >> 8) & 255}.${ip & 255}`;

let numero = 10000000;
export const pedido = (outros = {}) => ({
  servico: 2, data: segundaQueVem(), hora: "09:00", nome: "Cliente Teste",
  telefone: `(11) 9${numero++}`, turnstile: "humano", ...outros,
});
