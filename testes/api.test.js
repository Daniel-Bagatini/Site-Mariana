import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { agoraEmSaoPaulo, somarDias } from "../servidor/horarios.js";
import { ORIGEM, pedido, segundaQueVem, subirApi } from "./apoio.js";

const dia = segundaQueVem();
let api;
before(async () => { api = await subirApi(); });
after(() => api.fechar());
beforeEach(() => api.limpar());

const pedir = (outros) => api.chamar("POST", "/api/pedidos", pedido(outros));
const todos = async () => (await api.banco.prepare("SELECT * FROM agendamentos").all()).results;

describe("a cliente só solicita", () => {
  test("pedido entra como pendente e a resposta não fala em agendado", async () => {
    const r = await pedir();
    assert.equal(r.status, 201);
    assert.equal(r.dados.situacao, "pendente");
    assert.doesNotMatch(r.dados.mensagem, /agendado|confirmado/i);
    assert.equal((await todos())[0].situacao, "pendente");
  });

  test("mandar situação ou origem junto não muda nada", async () => {
    await pedir({ situacao: "confirmado", origem: "mari", status: "confirmado" });
    const [a] = await todos();
    assert.deepEqual([a.situacao, a.origem], ["pendente", "site"]);
  });

  test("o próprio banco recusa pedido do site já confirmado", async () => {
    await assert.rejects(api.banco.prepare(
      `INSERT INTO agendamentos (id, cliente, telefone, servico, data, inicio_min, fim_min, livre_em_min, situacao, origem)
       VALUES ('x', 'A', '1', 'S', '2027-01-04', 540, 600, 600, 'confirmado', 'site')`).run(), /site_so_solicita/);
  });
});

describe("painel fechado", () => {
  const rotas = [
    ["GET", "/agendamentos?situacao=pendente"], ["POST", "/agendamentos", pedido()],
    ["PUT", "/agendamentos/abc", { situacao: "confirmado" }], ["GET", "/folgas"], ["GET", "/servicos"],
    ["PUT", "/expediente", { dias: [] }], ["GET", "/configuracao"], ["GET", "/nao-existe"],
  ];
  test("sem sessão, com sessão inventada ou vencida, nada responde", async () => {
    const { resumir } = await import("../servidor/sessao.js");
    await api.banco.prepare("INSERT OR REPLACE INTO sessoes VALUES (?, 1, '2020-01-01T00:00:00Z')").bind(await resumir("vencida")).run();
    for (const [metodo, caminho, corpo] of rotas) {
      for (const cookie of ["", "__Host-sessao=inventada", "__Host-sessao=vencida"]) {
        const r = await api.chamar(metodo, `/api/painel${caminho}`, corpo, { cookie, origin: ORIGEM });
        assert.equal(r.status, 401, `${metodo} ${caminho} ${cookie}`);
      }
    }
    assert.equal((await todos()).length, 0);
  });

  test("outro site não altera nada usando o cookie da Mari", async () => {
    for (const cabecalhos of [{}, { origin: "https://site-malicioso.example" }]) {
      const r = await api.chamar("PUT", "/api/painel/expediente", { dias: [] }, { cookie: "__Host-sessao=codigo-de-teste", ...cabecalhos });
      assert.equal(r.status, 403);
    }
  });
});

describe("sobreposição", () => {
  test("20 pedidos simultâneos para o mesmo horário: só um entra", async () => {
    const r = await Promise.all(Array.from({ length: 20 }, () => pedir()));
    assert.equal(r.filter((x) => x.status === 201).length, 1);
    assert.equal(r.filter((x) => x.status === 409).length, 19);
    assert.equal((await todos()).length, 1);
  });

  test("simultâneos com durações e inícios diferentes nunca se cruzam", async () => {
    const horas = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "17:30", "18:00"];
    const r = await Promise.all(horas.flatMap((hora) => [1, 2, 3].map((servico) => pedir({ hora, servico }))));
    assert.ok(r.every((x) => [201, 409].includes(x.status)));
    const lista = (await todos()).sort((a, b) => a.inicio_min - b.inicio_min);
    assert.ok(lista.length >= 2);
    lista.slice(1).forEach((a, i) => assert.ok(a.inicio_min >= lista[i].livre_em_min));
  });

  test("o banco segura a disputa mesmo sem a checagem da API", async () => {
    const inserir = (id, inicio, fim) => api.banco.prepare(
      `INSERT INTO agendamentos (id, cliente, telefone, servico, data, inicio_min, fim_min, livre_em_min, situacao, origem)
       VALUES (?, 'A', '1', 'S', ?, ?, ?, ?, 'pendente', 'site')`).bind(id, dia, inicio, fim, fim).run();
    await inserir("a", 600, 660);
    for (const [inicio, fim] of [[600, 660], [570, 601], [659, 700], [610, 620], [540, 720]]) {
      await assert.rejects(inserir("b", inicio, fim), /horario_ocupado/);
    }
    await inserir("c", 540, 600); // encostado pode
  });

  test("pendente reserva; recusado e cancelado liberam", async () => {
    for (const situacao of ["recusado", "cancelado"]) {
      assert.equal((await pedir()).status, 201);
      assert.ok(!(await api.livres(2, dia)).includes("09:00"));
      assert.equal((await pedir()).status, 409);
      const a = (await todos()).find((x) => x.situacao === "pendente");
      assert.equal((await api.mari("PUT", `/agendamentos/${a.id}`, { situacao })).status, 200);
      assert.ok((await api.livres(2, dia)).includes("09:00"));
    }
  });
});

describe("horários livres", () => {
  test("mudam com a duração e com o intervalo, e não vazam dados", async () => {
    const tarde = ["13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00"];
    assert.deepEqual(await api.livres(3, dia), ["09:00", "09:30", "10:00", ...tarde]);
    await pedir({ nome: "Nome Secreto", telefone: "11 91234-5678", hora: "10:00" });
    // Ocupado das 10h às 11h, com 10 min de intervalo dos dois lados
    assert.deepEqual(await api.livres(1, dia), ["09:00", "11:30", ...tarde]);
    for (const caminho of ["/api/site", "/api/horarios?servico=1"]) {
      const { texto } = await api.chamar("GET", caminho);
      assert.doesNotMatch(texto, /Secreto|91234|pendente|cliente/i);
    }
  });

  test("a grade traz o almoço, mas ele nunca vem como livre nem é aceito", async () => {
    const { grade, dias } = (await api.chamar("GET", "/api/horarios?servico=1")).dados;
    assert.deepEqual(Object.keys(grade), ["1"]);
    assert.deepEqual([grade[1].length, grade[1][0], grade[1].at(-1)], [19, "09:00", "18:00"]);
    for (const hora of ["12:00", "12:30"]) {
      assert.ok(grade[1].includes(hora) && !dias[dia].includes(hora));
      assert.equal((await pedir({ hora, servico: 1 })).status, 409);
      assert.equal((await api.mari("POST", "/agendamentos", pedido({ hora, servico: 1 }))).status, hora === "12:00" ? 201 : 409);
    }
  });

  test("folga fecha o dia inteiro ou só um período, e reabre", async () => {
    await api.mari("POST", "/folgas", { data: dia });
    assert.deepEqual(await api.livres(1, dia), []);
    assert.equal((await pedir()).status, 409);
    const { folgas } = (await api.mari("GET", "/folgas")).dados;
    assert.deepEqual([folgas.length, folgas[0].data], [1, dia]);
    await api.mari("DELETE", `/folgas/${folgas[0].id}`);
    await api.mari("POST", "/folgas", { data: dia, inicio: "12:00", fim: "24:00" });
    assert.equal((await api.livres(1, dia)).at(-1), "11:30");
  });
});

test("folga de vários dias, sem repetir e com limite", async () => {
  await api.mari("POST", "/folgas", { data: dia });
  const r = await api.mari("POST", "/folgas", { data: dia, ate: somarDias(dia, 6) });
  assert.equal(r.dados.dias, 7);
  assert.equal((await api.mari("GET", "/folgas")).dados.folgas.length, 7);
  assert.equal((await api.mari("POST", "/folgas", { data: dia, ate: somarDias(dia, -1) })).status, 400);
  assert.equal((await api.mari("POST", "/folgas", { data: dia, ate: somarDias(dia, 90) })).status, 400);
});

test("folgas de um período, inclusive as que já passaram", async () => {
  const ontem = somarDias(agoraEmSaoPaulo().data, -1);
  await api.mari("POST", "/folgas", { data: ontem });
  await api.mari("POST", "/folgas", { data: dia });
  const datas = async (filtro = "") => (await api.mari("GET", `/folgas${filtro}`)).dados.folgas.map((f) => f.data);
  assert.deepEqual(await datas(), [dia]);
  assert.deepEqual(await datas(`?de=${ontem}&ate=${ontem}`), [ontem]);
  assert.equal((await api.mari("GET", `/folgas?de=${ontem}`)).status, 400);
});

describe("validação do pedido", () => {
  test("recusa dados ruins sem gravar nada", async () => {
    const ruins = [
      { servico: undefined }, { servico: 999 }, { servico: 0 }, { servico: "1" }, { servico: [1] }, { servico: "1 OR 1=1" },
      { data: "2027-02-30" }, { data: null }, { hora: "9h" }, { hora: "25:00" },
      { nome: "" }, { nome: "x".repeat(81) }, { nome: { a: 1 } }, { nome: "Ana\u202e" }, { telefone: "123" },
    ];
    for (const ruim of ruins) assert.equal((await pedir(ruim)).status, 400, JSON.stringify(ruim));
    assert.equal((await api.chamar("POST", "/api/pedidos", "{quebrado")).status, 400);
    assert.equal((await api.chamar("POST", "/api/pedidos", "x".repeat(20_000))).status, 413);
    assert.equal((await api.chamar("POST", "/api/pedidos", "a=1", { "content-type": "text/plain" })).status, 415);
    assert.equal((await todos()).length, 0);
  });

  test("recusa horário passado, distante, fora do expediente ou fora da grade", async () => {
    const hoje = agoraEmSaoPaulo().data;
    for (const fora of [
      { data: somarDias(hoje, -1) }, { data: somarDias(hoje, 200) }, { hora: "08:30" }, { hora: "18:30" },
      { hora: "11:30" }, { hora: "09:07" },
    ]) assert.equal((await pedir(fora)).status, 409, JSON.stringify(fora));
    assert.equal((await todos()).length, 0);
  });

  test("robô não passa, e sem a chave ninguém passa", async () => {
    for (const turnstile of [undefined, "", "robo", 1]) assert.equal((await pedir({ turnstile })).status, 403);
    assert.equal((await todos()).length, 0);
    const semChave = await subirApi({ segredo: null });
    try {
      assert.equal((await semChave.chamar("POST", "/api/pedidos", pedido())).status, 500);
    } finally {
      await semChave.fechar();
    }
  });

  test("verificação vencida tem código próprio, para o site reenviar; chave errada não culpa a cliente", async () => {
    const vencida = await pedir({ turnstile: "vencido" });
    assert.deepEqual([vencida.status, vencida.dados.erro], [403, "verificacao_vencida"]);
    const chaveErrada = await subirApi({ segredo: "colada-errado" });
    try {
      const r = await chaveErrada.chamar("POST", "/api/pedidos", pedido());
      assert.deepEqual([r.status, r.dados.erro], [503, "verificacao_fora_do_ar"]);
      assert.match(r.dados.mensagem, /WhatsApp/);
    } finally {
      await chaveErrada.fechar();
    }
  });

  test("o mesmo telefone tem no máximo 3 pedidos pendentes", async () => {
    const telefone = "11 97777-0000";
    const r = await Promise.all(["09:00", "10:30", "14:00", "15:30"].map((hora) => pedir({ hora, telefone, servico: 1 })));
    assert.deepEqual(r.map((x) => x.status).sort(), [201, 201, 201, 429]);
  });
});

describe("painel da Mari", () => {
  test("lista com cliente e serviço, aceita, cancela e não volta atrás", async () => {
    await pedir({ servico: 3, nome: "  Ana   Lima " });
    const { dados } = await api.mari("GET", "/agendamentos?situacao=pendente");
    const [a] = dados.agendamentos;
    assert.equal(a.cliente, "Ana Lima");
    assert.deepEqual([a.inicio, a.fim], ["09:00", "11:00"]);
    assert.equal(a.servico, "Longo");

    const mudar = async (situacao) => (await api.mari("PUT", `/agendamentos/${a.id}`, { situacao })).status;
    assert.equal(await mudar("confirmado"), 200);
    assert.equal(await mudar("recusado"), 409);
    assert.equal(await mudar("cancelado"), 200);
    assert.equal(await mudar("confirmado"), 409);
    assert.equal(await mudar("pendente"), 400);
    assert.equal((await api.mari("PUT", "/agendamentos/nao-existe", { situacao: "confirmado" })).status, 404);
  });

  test("lança fora do expediente, mas não sobre outro horário", async () => {
    const r = await api.mari("POST", "/agendamentos", pedido({ hora: "19:00" }));
    assert.deepEqual([r.status, r.dados.situacao], [201, "confirmado"]);
    assert.equal((await api.mari("POST", "/agendamentos", pedido({ hora: "19:30" }))).status, 409);
    assert.equal((await api.mari("POST", "/agendamentos", pedido({ hora: "23:30" }))).status, 400);
    const folga = await api.mari("POST", "/folgas", { data: dia });
    assert.equal(folga.dados.agendamentosNoPeriodo, 1);
  });

  test("intervalo extra soma com o dos Ajustes, fecha o horário no site e barra outra cliente", async () => {
    // 9h às 10h, mais 10 min dos Ajustes e 37 extras: livre às 10h47
    assert.equal((await api.mari("POST", "/agendamentos", pedido({ intervaloExtra: 37 }))).status, 201);
    const [a] = (await api.mari("GET", `/agendamentos?de=${dia}&ate=${dia}`)).dados.agendamentos;
    assert.deepEqual([a.fim, a.livreEm], ["10:00", "10:47"]);
    assert.equal((await api.livres(1, dia))[0], "11:00");
    assert.equal((await api.mari("POST", "/agendamentos", pedido({ hora: "10:30" }))).status, 409);
    for (const intervaloExtra of [0, -5, 241, 1.5, "10", null]) {
      assert.equal((await api.mari("POST", "/agendamentos", pedido({ hora: "15:00", intervaloExtra }))).status, 400, String(intervaloExtra));
    }
    // O pedido do site não escolhe intervalo
    await pedir({ hora: "15:00", intervaloExtra: 200 });
    const todosDoDia = (await api.mari("GET", `/agendamentos?de=${dia}&ate=${dia}`)).dados.agendamentos;
    assert.equal(todosDoDia.at(-1).livreEm, "16:10");
  });

  test("edita serviço sem mexer no que já foi marcado", async () => {
    const { dados } = await api.mari("POST", "/servicos", { nome: "Novo", duracaoMin: 45, ativo: true });
    await pedir({ servico: dados.id });
    assert.equal((await api.mari("PUT", `/servicos/${dados.id}`, { nome: "Outro", duracaoMin: 90, ativo: false })).status, 200);
    const lista = (await api.mari("GET", "/agendamentos?situacao=pendente")).dados.agendamentos;
    assert.deepEqual([lista[0].servico, lista[0].fim], ["Novo", "09:45"]);
    assert.ok(!(await api.chamar("GET", "/api/site")).texto.includes("Outro"));
    assert.equal((await pedir({ servico: dados.id, hora: "14:00" })).status, 400);
  });

  test("troca expediente e configuração, e recusa valores ruins", async () => {
    const antes = (await api.mari("GET", "/expediente")).dados;
    const config = (await api.mari("GET", "/configuracao")).dados;
    try {
      const periodo = { diaSemana: 1, inicio: "20:00", ultimoInicio: "22:00", almocoInicio: null, almocoFim: null };
      assert.equal((await api.mari("PUT", "/expediente", { dias: [periodo] })).status, 200);
      assert.equal((await api.mari("PUT", "/configuracao", { ...config, passoMin: 60 })).status, 200);
      assert.deepEqual(await api.livres(3, dia), ["20:00", "21:00", "22:00"]);
      for (const dias of [null, [periodo, periodo], [{ ...periodo, ultimoInicio: "19:00" }], [{ ...periodo, almocoInicio: "21:00" }], [null]]) {
        assert.equal((await api.mari("PUT", "/expediente", { dias })).status, 400);
      }
      assert.equal((await api.mari("PUT", "/configuracao", { ...config, passoMin: 0 })).status, 400);
    } finally {
      await api.mari("PUT", "/expediente", antes);
      await api.mari("PUT", "/configuracao", config);
    }
  });
});
