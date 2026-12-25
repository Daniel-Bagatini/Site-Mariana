import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { agoraEmSaoPaulo, somarDias } from "../servidor/horarios.js";
import { ORIGEM, pedido, segundaQueVem, subirApi } from "./apoio.js";

const ontem = somarDias(agoraEmSaoPaulo().data, -1);
const futuro = segundaQueVem();
let api;
before(async () => { api = await subirApi(); });
after(() => api.fechar());
beforeEach(async () => {
  await api.limpar();
  await api.mari("PUT", "/servicos/1", { nome: "Curto", duracaoMin: 30, precoCentavos: 4550, ativo: true });
  await api.mari("PUT", "/servicos/2", { nome: "Médio", duracaoMin: 60, precoCentavos: null, ativo: true });
});

const resumo = async (de, ate = de) => (await api.mari("GET", `/resumo?de=${de}&ate=${ate}`)).dados;
const marcar = async (outros) => (await api.mari("POST", "/agendamentos", pedido(outros))).dados.id;
const gastar = (outros) => api.mari("POST", "/despesas", { data: ontem, descricao: "Esmaltes", valorCentavos: 1025, ...outros });

test("ganho só conta depois do horário, e o lucro desconta as despesas", async () => {
  await marcar({ data: ontem, servico: 1, hora: "09:00" });
  await marcar({ data: ontem, servico: 1, hora: "10:00" });
  await marcar({ data: futuro, servico: 1, hora: "09:00" });
  await gastar();
  const { totais, servicos, agendamentos } = await resumo(ontem, futuro);
  assert.deepEqual(totais, { ganhos: 9100, previsto: 4550, despesas: 1025, lucro: 8075, realizados: 2, marcados: 1, semValor: 0 });
  assert.deepEqual(servicos, [{ nome: "Curto", quantidade: 2, ganhos: 9100 }]);
  assert.deepEqual(agendamentos.map((a) => a.realizado), [true, true, false]);
  // Só o dia pedido
  assert.equal((await resumo(futuro)).totais.despesas, 0);
});

test("pedido sem resposta, recusado e cancelado não contam", async () => {
  await api.chamar("POST", "/api/pedidos", pedido({ servico: 1 }));
  const cancelado = await marcar({ data: ontem, servico: 1 });
  await api.mari("PUT", `/agendamentos/${cancelado}`, { situacao: "cancelado" });
  const { totais, agendamentos } = await resumo(ontem, futuro);
  assert.deepEqual([totais.ganhos, totais.previsto, totais.realizados], [0, 0, 0]);
  assert.deepEqual(agendamentos.map((a) => a.situacao), ["pendente"]);
});

test("mudar o preço não mexe no que já tinha valor, mas completa os vazios", async () => {
  await marcar({ data: ontem, servico: 1, hora: "09:00" });
  await marcar({ data: ontem, servico: 2, hora: "10:00" });
  assert.equal((await resumo(ontem)).totais.semValor, 1);
  await api.mari("PUT", "/servicos/1", { nome: "Curto", duracaoMin: 30, precoCentavos: 9999, ativo: true });
  await api.mari("PUT", "/servicos/2", { nome: "Outro nome", duracaoMin: 60, precoCentavos: 6000, ativo: true });
  assert.deepEqual((await resumo(ontem)).agendamentos.map((a) => a.valorCentavos), [4550, 6000]);
});

test("a Mari corrige o valor de um atendimento, inclusive para zero ou vazio", async () => {
  const id = await marcar({ data: ontem, servico: 1 });
  for (const valorCentavos of [5000, 0, null]) {
    assert.equal((await api.mari("PUT", `/valores/${id}`, { valorCentavos })).status, 200);
    const { totais, agendamentos } = await resumo(ontem);
    assert.deepEqual([agendamentos[0].valorCentavos, totais.ganhos, totais.semValor], [valorCentavos, valorCentavos ?? 0, valorCentavos === null ? 1 : 0]);
  }
  for (const valorCentavos of [-1, 1.5, "50", 10_000_001, undefined]) {
    assert.equal((await api.mari("PUT", `/valores/${id}`, { valorCentavos })).status, 400);
  }
  assert.equal((await api.mari("PUT", "/valores/nao-existe", { valorCentavos: 1 })).status, 404);
});

test("despesas: cria, edita, exclui e recusa dados ruins", async () => {
  const { id } = (await gastar()).dados;
  assert.equal((await api.mari("PUT", `/despesas/${id}`, { data: ontem, descricao: "Lixas", valorCentavos: 700 })).status, 200);
  assert.deepEqual((await resumo(ontem)).despesas, [{ id, data: ontem, descricao: "Lixas", valorCentavos: 700 }]);
  for (const ruim of [{ valorCentavos: 0 }, { valorCentavos: -5 }, { descricao: "" }, { data: "2026-02-30" }]) {
    assert.equal((await gastar(ruim)).status, 400, JSON.stringify(ruim));
  }
  assert.equal((await api.mari("DELETE", `/despesas/${id}`)).status, 200);
  assert.equal((await api.mari("DELETE", `/despesas/${id}`)).status, 404);
  assert.equal((await resumo(ontem)).totais.lucro, 0);
});

test("ganho por fora soma nos ganhos, no lucro e nos trabalhos do mesmo tipo", async () => {
  await marcar({ data: ontem, servico: 1 });
  const lancar = (outros) => api.mari("POST", "/ganhos", { data: ontem, servico: "Curto", valorCentavos: 3000, observacao: "Na casa dela", ...outros });
  const { id } = (await lancar()).dados;
  await lancar({ servico: "Decoração", valorCentavos: 1500, observacao: null });
  await gastar();
  const r = await resumo(ontem);
  assert.deepEqual([r.totais.ganhos, r.totais.lucro], [9050, 8025]);
  assert.deepEqual(r.servicos, [{ nome: "Curto", quantidade: 2, ganhos: 7550 }, { nome: "Decoração", quantidade: 1, ganhos: 1500 }]);
  assert.deepEqual(r.porFora[0], { id, data: ontem, servico: "Curto", valorCentavos: 3000, observacao: "Na casa dela" });

  assert.equal((await api.mari("PUT", `/ganhos/${id}`, { data: ontem, servico: "Curto", valorCentavos: 100 })).status, 200);
  assert.equal((await resumo(ontem)).totais.ganhos, 6150);
  assert.equal((await api.mari("DELETE", `/ganhos/${id}`)).status, 200);
  assert.equal((await api.mari("DELETE", `/ganhos/${id}`)).status, 404);
  assert.equal((await resumo(ontem)).totais.ganhos, 6050);

  for (const ruim of [{ data: futuro }, { valorCentavos: 0 }, { servico: "" }, { observacao: "x".repeat(201) }, { observacao: 5 }]) {
    assert.equal((await lancar(ruim)).status, 400, JSON.stringify(ruim));
  }
  // Não ocupa horário nem aparece como agendamento
  assert.equal((await resumo(ontem)).agendamentos.length, 1);
});

test("período: no máximo um ano e na ordem certa", async () => {
  for (const [de, ate] of [[futuro, ontem], ["2025-01-01", "2026-06-01"], ["ontem", ontem]]) {
    assert.equal((await api.mari("GET", `/resumo?de=${de}&ate=${ate}`)).status, 400);
  }
  assert.equal((await api.mari("GET", "/resumo?de=2028-01-01&ate=2028-12-31")).status, 200); // bissexto
});

describe("o financeiro é só da Mari", () => {
  test("sem login, nada responde", async () => {
    for (const [metodo, caminho, corpo] of [
      ["GET", `/resumo?de=${ontem}&ate=${ontem}`], ["POST", "/despesas", {}], ["PUT", "/despesas/1", {}],
      ["DELETE", "/despesas/1"], ["PUT", "/valores/1", {}],
      ["POST", "/ganhos", {}], ["PUT", "/ganhos/1", {}], ["DELETE", "/ganhos/1"],
    ]) assert.equal((await api.chamar(metodo, `/api/painel${caminho}`, corpo, { origin: ORIGEM })).status, 401, caminho);
  });

  test("o site mostra o preço que está no painel, e o preço vazio continua vazio", async () => {
    const precos = async () => (await api.chamar("GET", "/api/site")).dados.servicos.map((s) => [s.id, s.precoCentavos]);
    const antes = await precos();
    assert.deepEqual(antes.slice(0, 2), [[1, 4550], [2, null]]);
    // Mudou no painel, mudou no site
    await api.mari("PUT", "/servicos/2", { nome: "Médio", duracaoMin: 60, precoCentavos: 8000, ativo: true });
    assert.deepEqual((await precos())[1], [2, 8000]);
  });

  test("o site aberto não mostra ganhos, e o pedido não escolhe o valor", async () => {
    assert.doesNotMatch((await api.chamar("GET", "/api/site")).texto, /valor|ganho|despesa/i);
    await api.chamar("POST", "/api/pedidos", pedido({ servico: 1, valorCentavos: 1, preco_centavos: 1 }));
    assert.equal((await resumo(futuro)).agendamentos[0].valorCentavos, 4550);
  });
});
