// Sobe a API de verdade (mesmo motor da Cloudflare) com um banco vazio em memória.
import { readFile, readdir } from "node:fs/promises";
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

export async function subirApi({ segredo = "segredo-de-teste" } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    // O primeiro da lista é a entrada
    modules: ["index.js", ...(await readdir("servidor")).filter((a) => a !== "index.js")]
      .map((a) => ({ type: "ESModule", path: `servidor/${a}` })),
    compatibilityDate: "2026-12-15",
    d1Databases: ["BANCO"],
    bindings: segredo ? { TURNSTILE_SEGREDO: segredo } : {},
    // Turnstile de mentira: só aprova a resposta "humano". Nada sai para a internet.
    outboundService: async (request) => {
      if (request.url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") return new Response("", { status: 500 });
      const { secret, response } = await request.json();
      return Response.json({ success: secret === "segredo-de-teste" && response === "humano" });
    },
  }));
  const banco = await mf.getD1Database("BANCO");
  const rodarSql = async (sql) => {
    for (const comando of separarSql(sql)) await banco.prepare(comando).run();
  };
  const pasta = "banco/migracoes/";
  for (const arquivo of (await readdir(pasta)).sort()) await rodarSql(await readFile(pasta + arquivo, "utf8"));
  await rodarSql(DADOS);
  await banco.prepare("INSERT INTO sessoes VALUES (?, '2999-01-01T00:00:00Z')").bind(await resumir(CODIGO)).run();

  async function chamar(metodo, caminho, corpo, cabecalhos = {}) {
    const r = await mf.dispatchFetch(ORIGEM + caminho, {
      method: metodo,
      headers: { ...(corpo === undefined ? {} : { "content-type": "application/json" }), ...cabecalhos },
      body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
    const texto = await r.text();
    return { status: r.status, texto, dados: JSON.parse(texto) };
  }
  return {
    banco,
    chamar,
    mari: (metodo, caminho, corpo) => chamar(metodo, `/api/painel${caminho}`, corpo, { cookie: `__Host-sessao=${CODIGO}`, origin: ORIGEM }),
    livres: async (servico, data) => (await chamar("GET", `/api/horarios?servico=${servico}`)).dados.dias[data] ?? [],
    limpar: () => banco.batch([banco.prepare("DELETE FROM agendamentos"), banco.prepare("DELETE FROM folgas")]),
    fechar: () => mf.dispose(),
  };
}

/** Próxima segunda-feira a pelo menos 7 dias de hoje. */
export function segundaQueVem() {
  let data = somarDias(agoraEmSaoPaulo().data, 7);
  while (diaDaSemana(data) !== 1) data = somarDias(data, 1);
  return data;
}

let numero = 10000000;
export const pedido = (outros = {}) => ({
  servico: 2, data: segundaQueVem(), hora: "09:00", nome: "Cliente Teste",
  telefone: `(11) 9${numero++}`, turnstile: "humano", ...outros,
});
