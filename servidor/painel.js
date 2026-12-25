// Parte da Mari. index.js só chama estas funções depois de exigirMari().
import {
  buscarServico, gravarLancamentoDaMari, lerConfiguracao, traduzirErroDoBanco,
} from "./agendamentos.js";
import { validarValor } from "./financeiro.js";
import { agoraEmSaoPaulo, paraHora, somarDias } from "./horarios.js";
import {
  ErroDoPedido, invalido, lerJson, validarData, validarHora, validarInteiro, validarServico, validarTelefone,
  validarTexto,
} from "./validacao.js";

const naoEncontrado = () => new ErroDoPedido(404, "nao_encontrado", "Não encontrado.");
const OK = { ok: true };

// ---- Agendamentos ----
export async function listarAgendamentos({ banco, url }) {
  const filtros = [];
  const valores = [];
  const situacao = url.searchParams.get("situacao");
  if (situacao) {
    if (!["pendente", "confirmado", "recusado", "cancelado"].includes(situacao)) throw invalido("Situação inválida.");
    filtros.push("situacao = ?");
    valores.push(situacao);
  }
  // Sem datas, só os pendentes: a lista completa cresceria para sempre
  if (situacao !== "pendente" || url.searchParams.has("de") || url.searchParams.has("ate")) {
    filtros.push("data BETWEEN ? AND ?");
    valores.push(validarData(url.searchParams.get("de"), "Data inicial"), validarData(url.searchParams.get("ate"), "Data final"));
  }
  const { results } = await banco.prepare(
    `SELECT * FROM agendamentos WHERE ${filtros.join(" AND ")} ORDER BY data, inicio_min`,
  ).bind(...valores).all();
  return {
    agendamentos: results.map((a) => ({
      id: a.id, cliente: a.cliente, telefone: a.telefone, servico: a.servico, data: a.data,
      inicio: paraHora(a.inicio_min), fim: paraHora(a.fim_min),
      livreEm: paraHora(Math.min(a.livre_em_min, 1440)), // fim mais o intervalo
      situacao: a.situacao, origem: a.origem, criadoEm: a.criado_em,
    })),
  };
}

/**
 * Lançamento manual: pode ficar no almoço, fora do expediente ou em folga, mas nunca sobre outro horário.
 * `intervaloExtra` (minutos) soma com o intervalo dos Ajustes e fecha o horário seguinte só nesse dia.
 */
export async function lancarAgendamento({ banco, request }) {
  const corpo = await lerJson(request);
  const idDoServico = validarServico(corpo.servico);
  const dados = {
    cliente: validarTexto(corpo.nome, "Nome", 2, 80),
    telefone: validarTelefone(corpo.telefone),
    data: validarData(corpo.data),
    inicio: validarHora(corpo.hora),
  };
  const extra = corpo.intervaloExtra === undefined ? 0 : validarInteiro(corpo.intervaloExtra, "Intervalo", 1, 240);
  const [servico, configuracao] = await Promise.all([buscarServico(banco, idDoServico), lerConfiguracao(banco)]);
  const id = await gravarLancamentoDaMari(banco, { ...dados, servico, intervalo: configuracao.intervalo_min + extra });
  return { id, situacao: "confirmado" };
}

export async function mudarSituacao({ banco, request, id }) {
  const { situacao } = await lerJson(request);
  if (!["confirmado", "recusado", "cancelado"].includes(situacao)) throw invalido("Situação inválida.");
  let resultado;
  try {
    resultado = await banco.prepare("UPDATE agendamentos SET situacao = ? WHERE id = ?").bind(situacao, id).run();
  } catch (erro) {
    throw traduzirErroDoBanco(erro);
  }
  if (!resultado.meta.changes) throw naoEncontrado();
  return { id, situacao };
}

// ---- Folgas ----
/** As de um período, para o calendário. Sem datas, de hoje em diante: as que passaram não interessam mais. */
export async function listarFolgas({ banco, url }) {
  const temPeriodo = url.searchParams.has("de") || url.searchParams.has("ate");
  const de = temPeriodo ? validarData(url.searchParams.get("de"), "Data inicial") : agoraEmSaoPaulo().data;
  const ate = temPeriodo ? validarData(url.searchParams.get("ate"), "Data final") : "9999-12-31";
  const { results } = await banco.prepare("SELECT * FROM folgas WHERE data BETWEEN ? AND ? ORDER BY data, inicio_min")
    .bind(de, ate).all();
  return { folgas: results.map((f) => ({ id: f.id, data: f.data, inicio: paraHora(f.inicio_min), fim: paraHora(f.fim_min) })) };
}

/**
 * Um dia ou vários seguidos (`ate`, para férias). Sem início e fim, vale o dia inteiro.
 * Não cancela nada: só avisa quantos agendamentos já existem no período.
 */
export async function criarFolga({ banco, request }) {
  const corpo = await lerJson(request);
  const data = validarData(corpo.data);
  const ate = corpo.ate === undefined ? data : validarData(corpo.ate, "Data final");
  const diaInteiro = corpo.inicio === undefined && corpo.fim === undefined;
  const inicio = diaInteiro ? 0 : validarHora(corpo.inicio, "Início");
  const fim = diaInteiro ? 1440 : validarHora(corpo.fim, "Fim", true);
  if (inicio >= fim) throw invalido("O fim precisa ser depois do início.");
  if (ate < data) throw invalido("A data final precisa ser depois da inicial.");
  if (ate > somarDias(data, 89)) throw invalido("Marque no máximo 90 dias por vez.");

  const dias = [];
  for (let d = data; d <= ate; d = somarDias(d, 1)) dias.push(d);
  const resultados = await banco.batch([
    ...dias.map((d) => banco.prepare("INSERT OR IGNORE INTO folgas (data, inicio_min, fim_min) VALUES (?, ?, ?)").bind(d, inicio, fim)),
    banco.prepare(
      `SELECT COUNT(*) AS total FROM agendamentos
       WHERE data BETWEEN ? AND ? AND situacao IN ('pendente', 'confirmado') AND inicio_min < ? AND fim_min > ?`,
    ).bind(data, ate, fim, inicio),
  ]);
  return { dias: dias.length, agendamentosNoPeriodo: resultados.at(-1).results[0].total };
}

export async function apagarFolga({ banco, id }) {
  const { meta } = await banco.prepare("DELETE FROM folgas WHERE id = ?").bind(id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Serviços ----
export async function listarServicos({ banco }) {
  const { results } = await banco.prepare("SELECT * FROM servicos ORDER BY ativo DESC, id").all();
  return { servicos: results.map((s) => ({
    id: s.id, nome: s.nome, duracaoMin: s.duracao_min, precoCentavos: s.preco_centavos, ativo: s.ativo === 1,
  })) };
}

/** Confere o que chegou e devolve na ordem nome, duração, ativo, preço, usada nos dois comandos abaixo. */
async function lerServico(request) {
  const corpo = await lerJson(request);
  if (typeof corpo.ativo !== "boolean") throw invalido("Informe se o serviço está ativo.");
  const preco = corpo.precoCentavos ?? null; // o preço pode ficar vazio
  return [
    validarTexto(corpo.nome, "Nome do serviço", 2, 60), validarInteiro(corpo.duracaoMin, "Duração", 5, 720), Number(corpo.ativo),
    preco === null ? null : validarValor(preco),
  ];
}

export async function criarServico({ banco, request }) {
  const { meta } = await banco.prepare("INSERT INTO servicos (nome, duracao_min, ativo, preco_centavos) VALUES (?, ?, ?, ?)")
    .bind(...await lerServico(request)).run();
  return { id: meta.last_row_id };
}

/** O preço novo vale para os próximos horários e completa os que estavam sem valor. Os outros não mudam. */
export async function editarServico({ banco, request, id }) {
  const dados = await lerServico(request);
  // São dois comandos, e interessa o resultado do segundo: a vírgula sozinha pula o primeiro
  const [, { meta }] = await banco.batch([
    // Antes de trocar o nome, que é o que liga o agendamento ao serviço
    banco.prepare(
      `UPDATE agendamentos SET valor_centavos = ? WHERE valor_centavos IS NULL
       AND situacao IN ('pendente', 'confirmado') AND servico = (SELECT nome FROM servicos WHERE id = ?)`,
    ).bind(dados.at(-1), id),
    banco.prepare("UPDATE servicos SET nome = ?, duracao_min = ?, ativo = ?, preco_centavos = ? WHERE id = ?").bind(...dados, id),
  ]);
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Expediente ----
const horaOuNada = (min) => (min === null ? null : paraHora(min));

export async function verExpediente({ banco }) {
  const { results } = await banco.prepare("SELECT * FROM expediente ORDER BY dia_semana").all();
  return {
    dias: results.map((e) => ({
      diaSemana: e.dia_semana, inicio: paraHora(e.inicio_min), ultimoInicio: paraHora(e.ultimo_inicio_min),
      almocoInicio: horaOuNada(e.almoco_inicio_min), almocoFim: horaOuNada(e.almoco_fim_min),
    })),
  };
}

/** Troca a semana inteira de uma vez. Dia que não vier na lista fica sem atendimento. */
export async function trocarExpediente({ banco, request }) {
  const { dias } = await lerJson(request);
  if (!Array.isArray(dias) || dias.length > 7) throw invalido("Expediente inválido.");
  const linhas = dias.map((d) => {
    const dia = validarInteiro(d?.diaSemana, "Dia da semana", 0, 6);
    const inicio = validarHora(d.inicio, "Início");
    const ultimo = validarHora(d.ultimoInicio, "Último início");
    if (inicio > ultimo) throw invalido("O último início precisa ser depois do primeiro.");
    if (d.almocoInicio === null && d.almocoFim === null) return [dia, inicio, ultimo, null, null];
    const almoco = [validarHora(d.almocoInicio, "Início do almoço"), validarHora(d.almocoFim, "Fim do almoço")];
    if (almoco[0] >= almoco[1]) throw invalido("O fim do almoço precisa ser depois do início.");
    return [dia, inicio, ultimo, ...almoco];
  });
  if (new Set(linhas.map(([dia]) => dia)).size !== linhas.length) throw invalido("Há um dia da semana repetido.");
  await banco.batch([
    banco.prepare("DELETE FROM expediente"),
    ...linhas.map((l) => banco.prepare(
      `INSERT INTO expediente (dia_semana, inicio_min, ultimo_inicio_min, almoco_inicio_min, almoco_fim_min)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(...l)),
  ]);
  return OK;
}

// ---- Configuração ----
export async function verConfiguracao({ banco }) {
  const c = await lerConfiguracao(banco);
  return {
    intervaloMin: c.intervalo_min, passoMin: c.passo_min, mesesAbertos: c.meses_abertos,
    whatsapp: c.whatsapp, prazoCancelamentoHoras: c.prazo_cancelamento_horas,
  };
}

export async function trocarConfiguracao({ banco, request }) {
  const c = await lerJson(request);
  await banco.prepare(
    `UPDATE configuracao SET intervalo_min = ?, passo_min = ?, meses_abertos = ?, whatsapp = ?, prazo_cancelamento_horas = ?
     WHERE id = 1`,
  ).bind(
    validarInteiro(c.intervaloMin, "Intervalo", 0, 240),
    validarInteiro(c.passoMin, "Tempo entre inícios", 5, 240),
    validarInteiro(c.mesesAbertos, "Meses abertos", 1, 12),
    c.whatsapp === null ? null : validarTelefone(c.whatsapp),
    c.prazoCancelamentoHoras === null ? null : validarInteiro(c.prazoCancelamentoHoras, "Prazo de cancelamento", 0, 720),
  ).run();
  return OK;
}
