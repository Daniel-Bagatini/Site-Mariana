import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { criarAparelho } from "./aparelho.js";
import { ORIGEM, subirApi } from "./apoio.js";

let api, pasta;
before(async () => {
  api = await subirApi();
  pasta = await mkdtemp(join(tmpdir(), "publicar-"));
});
after(async () => {
  await api.fechar();
  await rm(pasta, { recursive: true, force: true });
});

const acesso = (caminho, corpo, origin = ORIGEM) => api.chamar("POST", `/api/acesso/${caminho}`, corpo, { origin });
const novoConvite = async () => (await api.mari("POST", "/convites")).dados.codigo;
const valorDoCookie = (r) => r.cookie?.split(";")[0];
const abrirPainel = async (cookie) => (await api.chamar("GET", "/api/painel/acessos", undefined, { cookie })).status;

async function cadastrar(aparelho, convite) {
  const opcoes = await acesso("cadastrar/opcoes", { convite });
  if (opcoes.status !== 201) return opcoes;
  return acesso("cadastrar", { convite, nome: "Celular", resposta: aparelho.criar(opcoes.dados.challenge) });
}
async function entrar(aparelho) {
  const { dados } = await acesso("entrar/opcoes");
  return acesso("entrar", { resposta: aparelho.assinar(dados.challenge) });
}

describe("páginas", () => {
  test("sem login, mudar o endereço só leva à tela de entrada", async () => {
    for (const caminho of ["/painel", "/painel/", "/painel/index.html", "/painel/painel.js", "/painel/pecas.js", "/painel/calendario.js", "/painel/resumo.js", "/painel/qualquer", "/painel/entrar/../painel.js", "/painel/#agenda"]) {
      for (const cookie of ["", "__Host-sessao=", "__Host-sessao=inventado", "sessao=1; admin=true"]) {
        const r = await api.pagina(caminho, cookie);
        assert.deepEqual([r.status, r.headers.get("location")], [302, "/painel/entrar"], caminho);
        assert.equal(await r.text(), "");
      }
    }
  });

  test("com login o painel abre, fora do Google e sem poder ser embutido em outro site", async () => {
    const r = await api.pagina("/painel/", "__Host-sessao=codigo-de-teste");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<title>Painel da Mari/);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal((await api.pagina("/painel/", "__Host-sessao=codigo-de-teste", "POST")).status, 405);
  });

  test("os arquivos fechados do painel não vão para a pasta pública", async () => {
    execFileSync(process.execPath, ["ferramentas/montar.js", "--destino", pasta]);
    const arquivos = await readdir(pasta, { recursive: true });
    assert.deepEqual(arquivos.filter((a) => a.startsWith("painel")).map((a) => a.replace("\\", "/")).sort(),
      ["painel", "painel/comum.js", "painel/entrar.html", "painel/entrar.js", "painel/painel.css"]);
    assert.deepEqual(arquivos.filter((a) => !/[\\/]/.test(a)).sort(),
      ["404.html", "_routes.json", "_worker.js", "assets", "css", "index.html", "js", "painel"]);
  });

  test("a tela de entrada é aberta", async () => {
    assert.equal((await api.pagina("/painel/entrar")).status, 200);
  });

  test("fora do painel, só a página inicial é entregue", async () => {
    assert.equal(await (await api.pagina("/")).text(), "arquivo /");
    for (const caminho of ["/%70ainel/", "//painel/", "/PAINEL/", "/painel.html", "/painel%2Findex.html", "/_worker.js", "/servidor/index.js", "/.dev.vars"]) {
      assert.equal(await (await api.pagina(caminho)).text(), "arquivo /nao-encontrado", caminho);
    }
  });

  test("endereço de versão antiga leva ao oficial", async () => {
    const publicado = await subirApi({ endereco: "mari.example" });
    try {
      for (const caminho of ["/", "/painel/", "/api/site"]) {
        const r = await publicado.pagina(caminho);
        assert.deepEqual([r.status, r.headers.get("location")], [308, `http://mari.example${caminho}`]);
      }
    } finally {
      await publicado.fechar();
    }
  });
});

describe("passkey", () => {
  test("cadastra com convite, sai e entra de novo", async () => {
    const aparelho = criarAparelho({ origem: ORIGEM });
    const cadastro = await cadastrar(aparelho, await novoConvite());
    assert.equal(cadastro.status, 200, cadastro.texto);
    for (const marca of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) assert.ok(cadastro.cookie.includes(marca));
    const cookie = valorDoCookie(cadastro);
    assert.equal(await abrirPainel(cookie), 200);

    await api.chamar("POST", "/api/painel/sair", undefined, { cookie, origin: ORIGEM });
    assert.equal(await abrirPainel(cookie), 401);
    const entrada = await entrar(aparelho);
    assert.equal(entrada.status, 200, entrada.texto);
    assert.equal(await abrirPainel(valorDoCookie(entrada)), 200);
  });

  test("sem convite, com convite inventado, vencido ou já usado, ninguém se cadastra", async () => {
    const novo = () => criarAparelho({ origem: ORIGEM });
    for (const convite of [undefined, "", "inventado", 1, {}]) assert.equal((await cadastrar(novo(), convite)).status, 401);

    const usado = await novoConvite();
    assert.equal((await cadastrar(novo(), usado)).status, 200);
    assert.equal((await cadastrar(novo(), usado)).status, 401);

    const vencido = await novoConvite();
    await api.banco.prepare("UPDATE convites SET expira_em = '2020-01-01T00:00:00Z'").run();
    assert.equal((await cadastrar(novo(), vencido)).status, 401);
  });

  test("dois aparelhos disputando o mesmo convite: só um entra", async () => {
    const convite = await novoConvite();
    const r = await Promise.all([1, 2, 3].map(() => cadastrar(criarAparelho({ origem: ORIGEM }), convite)));
    assert.equal(r.filter((x) => x.status === 200).length, 1);
  });

  test("recusa chave desconhecida, site falso, falta de digital e assinatura repetida", async () => {
    assert.equal((await entrar(criarAparelho({ origem: ORIGEM }))).status, 401);

    for (const defeito of [{ origem: "https://painel-da-mari.example" }, { endereco: "outro.example" }, { conferiuPessoa: false }]) {
      const r = await cadastrar(criarAparelho({ origem: ORIGEM, ...defeito }), await novoConvite());
      assert.equal(r.status, 400, JSON.stringify(defeito));
    }

    const aparelho = criarAparelho({ origem: ORIGEM });
    await cadastrar(aparelho, await novoConvite());
    const { dados } = await acesso("entrar/opcoes");
    const resposta = aparelho.assinar(dados.challenge);
    assert.equal((await acesso("entrar", { resposta })).status, 200);
    assert.equal((await acesso("entrar", { resposta })).status, 401, "repetida");
    assert.equal((await acesso("entrar", { resposta: aparelho.assinar("desafio-inventado") })).status, 401);

    const { dados: outro } = await acesso("entrar/opcoes");
    const adulterada = aparelho.assinar(outro.challenge);
    adulterada.response.signature = criarAparelho({ origem: ORIGEM }).assinar(outro.challenge).response.signature;
    assert.equal((await acesso("entrar", { resposta: adulterada })).status, 401, "assinada por outra chave");
    for (const ruim of [undefined, null, {}, { id: 1 }, { id: resposta.id }]) {
      assert.equal((await acesso("entrar", { resposta: ruim })).status, 401);
    }
  });

  test("outro site não usa as rotas de entrada", async () => {
    assert.equal((await acesso("entrar/opcoes", undefined, "https://site-malicioso.example")).status, 403);
  });
});

test("celular perdido: remover o acesso derruba a sessão e impede nova entrada, mas o último fica", async () => {
  const perdido = criarAparelho({ origem: ORIGEM });
  const cookie = valorDoCookie(await cadastrar(perdido, await novoConvite()));
  assert.equal(await abrirPainel(cookie), 200);

  const listar = async () => (await api.mari("GET", "/acessos")).dados.acessos;
  await api.mari("DELETE", `/acessos/${(await listar()).at(-1).id}`);
  assert.equal(await abrirPainel(cookie), 401);
  assert.equal((await entrar(perdido)).status, 401);

  for (const a of await listar()) if (!a.emUso) assert.equal((await api.mari("DELETE", `/acessos/${a.id}`)).status, 200);
  const [unico] = await listar();
  assert.equal((await api.mari("DELETE", `/acessos/${unico.id}`)).status, 409);
});

test("o banco não guarda nenhum código que sirva para entrar", async () => {
  const convite = await novoConvite();
  const tudo = JSON.stringify(await Promise.all(["convites", "sessoes"].map((t) => api.banco.prepare(`SELECT * FROM ${t}`).all())));
  assert.ok(!tudo.includes(convite) && !tudo.includes("codigo-de-teste"));
});
