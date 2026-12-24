// Parte da Mari. index.js só chama estas funções depois de exigirMari().
import {
  buscarServicos, gravarLancamentoDaMari, lerConfiguracao, traduzirErroDoBanco,
} from "./agendamentos.js";
import { paraHora } from "./horarios.js";
import {
  ErroDoPedido, invalido, lerJson, validarData, validarHora, validarInteiro, validarListaDeServicos,
  validarTelefone, validarTexto,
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
    `SELECT a.id, a.cliente, a.telefone, a.data, a.inicio_min, a.fim_min, a.situacao, a.origem, a.criado_em,
       (SELECT json_group_array(nome) FROM
         (SELECT nome FROM agendamento_servicos WHERE agendamento_id = a.id ORDER BY posicao)) AS servicos
     FROM agendamentos a WHERE ${filtros.join(" AND ")} ORDER BY a.data, a.inicio_min`,
  ).bind(...valores).all();
  return {
    agendamentos: results.map((a) => ({
      id: a.id, cliente: a.cliente, telefone: a.telefone, data: a.data,
      inicio: paraHora(a.inicio_min), fim: paraHora(a.fim_min),
      situacao: a.situacao, origem: a.origem, criadoEm: a.criado_em, servicos: JSON.parse(a.servicos),
    })),
  };
}

/** Lançamento manual: pode ficar fora do expediente ou em folga, mas nunca sobre outro horário. */
export async function lancarAgendamento({ banco, request }) {
  const corpo = await lerJson(request);
  const ids = validarListaDeServicos(corpo.servicos);
  const dados = {
    cliente: validarTexto(corpo.nome, "Nome", 2, 80),
    telefone: validarTelefone(corpo.telefone),
    data: validarData(corpo.data),
    inicio: validarHora(corpo.hora),
  };
  const [servicos, configuracao] = await Promise.all([buscarServicos(banco, ids), lerConfiguracao(banco)]);
  const id = await gravarLancamentoDaMari(banco, { ...dados, servicos, intervalo: configuracao.intervalo_min });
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
export async function listarFolgas({ banco }) {
  const { results } = await banco.prepare("SELECT * FROM folgas ORDER BY data, inicio_min").all();
  return { folgas: results.map((f) => ({ id: f.id, data: f.data, inicio: paraHora(f.inicio_min), fim: paraHora(f.fim_min) })) };
}

/** Sem início e fim, vale o dia inteiro. Avisa quantos agendamentos já existem no período. */
export async function criarFolga({ banco, request }) {
  const corpo = await lerJson(request);
  const data = validarData(corpo.data);
  const diaInteiro = corpo.inicio === undefined && corpo.fim === undefined;
  const inicio = diaInteiro ? 0 : validarHora(corpo.inicio, "Início");
  const fim = diaInteiro ? 1440 : validarHora(corpo.fim, "Fim", true);
  if (inicio >= fim) throw invalido("O fim precisa ser depois do início.");
  const [gravada, marcados] = await banco.batch([
    banco.prepare("INSERT INTO folgas (data, inicio_min, fim_min) VALUES (?, ?, ?)").bind(data, inicio, fim),
    banco.prepare(
      `SELECT COUNT(*) AS total FROM agendamentos
       WHERE data = ? AND situacao IN ('pendente', 'confirmado') AND inicio_min < ? AND fim_min > ?`,
    ).bind(data, fim, inicio),
  ]);
  return { id: gravada.meta.last_row_id, agendamentosNoPeriodo: marcados.results[0].total };
}

export async function apagarFolga({ banco, id }) {
  const { meta } = await banco.prepare("DELETE FROM folgas WHERE id = ?").bind(id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Serviços ----
export async function listarServicos({ banco }) {
  const { results } = await banco.prepare("SELECT * FROM servicos ORDER BY ativo DESC, id").all();
  return { servicos: results.map((s) => ({ id: s.id, nome: s.nome, duracaoMin: s.duracao_min, ativo: s.ativo === 1 })) };
}

async function lerServico(request) {
  const corpo = await lerJson(request);
  if (typeof corpo.ativo !== "boolean") throw invalido("Informe se o serviço está ativo.");
  return [validarTexto(corpo.nome, "Nome do serviço", 2, 60), validarInteiro(corpo.duracaoMin, "Duração", 5, 720), Number(corpo.ativo)];
}

export async function criarServico({ banco, request }) {
  const { meta } = await banco.prepare("INSERT INTO servicos (nome, duracao_min, ativo) VALUES (?, ?, ?)")
    .bind(...await lerServico(request)).run();
  return { id: meta.last_row_id };
}

export async function editarServico({ banco, request, id }) {
  const { meta } = await banco.prepare("UPDATE servicos SET nome = ?, duracao_min = ?, ativo = ? WHERE id = ?")
    .bind(...await lerServico(request), id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Expediente ----
export async function verExpediente({ banco }) {
  const { results } = await banco.prepare("SELECT * FROM expediente ORDER BY dia_semana, inicio_min").all();
  return { periodos: results.map((p) => ({ diaSemana: p.dia_semana, inicio: paraHora(p.inicio_min), fim: paraHora(p.fim_min) })) };
}

/** Troca a semana inteira de uma vez. */
export async function trocarExpediente({ banco, request }) {
  const { periodos } = await lerJson(request);
  if (!Array.isArray(periodos) || periodos.length > 28) throw invalido("Expediente inválido.");
  const linhas = periodos.map((p) => [
    validarInteiro(p?.diaSemana, "Dia da semana", 0, 6),
    validarHora(p.inicio, "Início"),
    validarHora(p.fim, "Fim", true),
  ]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  linhas.forEach(([dia, inicio, fim], i) => {
    if (inicio >= fim) throw invalido("O fim precisa ser depois do início.");
    const anterior = linhas[i - 1];
    if (anterior?.[0] === dia && inicio <= anterior[2]) throw invalido("Há períodos encostados ou sobrepostos no mesmo dia.");
  });
  await banco.batch([
    banco.prepare("DELETE FROM expediente"),
    ...linhas.map((l) => banco.prepare("INSERT INTO expediente (dia_semana, inicio_min, fim_min) VALUES (?, ?, ?)").bind(...l)),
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
