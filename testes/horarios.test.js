import assert from "node:assert/strict";
import { test } from "node:test";
import { agoraEmSaoPaulo, iniciosLivres, somarDias, ultimoDiaAberto } from "../servidor/horarios.js";
import { validarData, validarTelefone } from "../servidor/validacao.js";

const base = {
  data: "2027-01-04", duracao: 60, agora: { data: "2027-01-04", minutos: 0 },
  configuracao: { passo_min: 30, intervalo_min: 0, meses_abertos: 3 },
  expediente: [{ dia_semana: 1, inicio_min: 540, fim_min: 720 }], folgas: [], ocupados: [],
};

test("usa o dia de São Paulo mesmo quando em UTC já é amanhã", () => {
  assert.deepEqual(agoraEmSaoPaulo(new Date("2027-01-01T02:30:00Z")), { data: "2026-12-31", minutos: 23 * 60 + 30 });
  assert.deepEqual(agoraEmSaoPaulo(new Date("2027-01-01T03:00:00Z")), { data: "2027-01-01", minutos: 0 });
});

test("contas de dias atravessam mês, ano e fevereiro bissexto", () => {
  assert.equal(somarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(somarDias("2028-02-28", 1), "2028-02-29");
  assert.equal(ultimoDiaAberto("2026-12-24", 3), "2027-02-28");
});

test("só oferece início em que o serviço cabe no expediente", () => {
  assert.deepEqual(iniciosLivres(base), [540, 570, 600, 630, 660]);
  assert.deepEqual(iniciosLivres({ ...base, duracao: 180 }), [540]);
  assert.deepEqual(iniciosLivres({ ...base, duracao: 181 }), []);
});

test("não oferece horário que já passou, dia passado nem além do limite", () => {
  assert.deepEqual(iniciosLivres({ ...base, agora: { data: "2027-01-04", minutos: 600 } }), [630, 660]);
  assert.deepEqual(iniciosLivres({ ...base, agora: { data: "2027-01-05", minutos: 0 } }), []);
  assert.deepEqual(iniciosLivres({ ...base, data: "2027-04-05" }), []);
});

test("respeita o intervalo antes e depois de outra cliente", () => {
  const ocupados = [{ data: base.data, inicio_min: 600, livre_em_min: 640 }]; // 10h às 10h30 + 10 min
  const configuracao = { ...base.configuracao, intervalo_min: 10 };
  assert.deepEqual(iniciosLivres({ ...base, duracao: 30, configuracao, ocupados }), [540, 660, 690]);
});

test("telefone e data", () => {
  for (const t of ["(11) 98765-4321", "+55 11 98765-4321", "11987654321"]) assert.equal(validarTelefone(t), "5511987654321");
  assert.equal(validarTelefone("55987654321"), "5555987654321"); // DDD 55 não é código do país
  for (const t of ["987654321", "11 1234", "", null, 11987654321, "00987654321"]) assert.throws(() => validarTelefone(t));
  for (const d of ["2027-02-30", "2027-13-01", "04/01/2027", "", undefined]) assert.throws(() => validarData(d));
});
