import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { origemDaChamada } from "../servidor/limite.js";
import { ORIGEM, pedido, subirApi } from "./apoio.js";

let api;
before(async () => { api = await subirApi(); });
after(() => api.fechar());

const doIp = (ip) => ({ "cf-connecting-ip": ip, origin: ORIGEM });
const entrar = (ip) => api.chamar("POST", "/api/acesso/entrar/opcoes", undefined, doIp(ip));
const contar = (respostas, status) => respostas.filter((r) => r.status === status).length;

test("entrada do painel: depois de 40 tentativas, o mesmo endereço espera; os outros não", async () => {
  // Juntas, para conferir que chamadas simultâneas também não passam da conta
  const respostas = await Promise.all(Array.from({ length: 45 }, () => entrar("200.1.1.1")));
  assert.deepEqual([contar(respostas, 201), contar(respostas, 429)], [40, 5]);
  assert.equal((await entrar("200.1.1.2")).status, 201);

  await api.banco.prepare("UPDATE tentativas SET expira_em = '2020-01-01T00:00:00Z'").run();
  assert.equal((await entrar("200.1.1.1")).status, 201, "passado o prazo, volta a funcionar");
});

test("pedidos: no máximo 20 por hora do mesmo endereço, e erro de digitação não conta", async () => {
  const pedir = (outros) => api.chamar("POST", "/api/pedidos", pedido(outros), doIp("200.2.2.2"));
  for (let i = 0; i < 25; i++) assert.equal((await pedir({ nome: "" })).status, 400);
  for (let i = 0; i < 20; i++) assert.equal((await pedir({ turnstile: "robô" })).status, 403);
  assert.equal((await pedir()).status, 429);
});

test("o banco não guarda o endereço de internet", async () => {
  await entrar("200.3.3.3");
  const { results } = await api.banco.prepare("SELECT * FROM tentativas").all();
  assert.ok(results.length > 0 && !JSON.stringify(results).includes("200.3.3.3"));
});

test("no IPv6, vale a faixa da casa", () => {
  assert.equal(origemDaChamada("200.1.1.1"), "200.1.1.1");
  assert.equal(origemDaChamada("2804:14c:1:2:aaaa:bbbb:cccc:dddd"), "2804:14c:1:2");
  assert.equal(origemDaChamada("2804:14c:1:2::9"), "2804:14c:1:2");
  assert.equal(origemDaChamada("2804:14c::9"), "2804:14c:0:0");
  assert.equal(origemDaChamada("::1"), "0:0:0:0");
});
