// Ganhos, despesas e lucro da Mari. index.js só chama estas funções depois de exigirMari().
// Todo dinheiro anda em centavos, como número inteiro; só a tela transforma em reais.
//
// De onde vem cada número:
//   ganhos    agendamentos confirmados que já terminaram + tabela `ganhos` (serviços por fora)
//   despesas  tabela `despesas`
//   lucro     ganhos - despesas
import { agoraEmSaoPaulo, paraHora, somarDias } from "./horarios.js";
import { ErroDoPedido, invalido, lerJson, validarData, validarTexto } from "./validacao.js";

const naoEncontrado = () => new ErroDoPedido(404, "nao_encontrado", "Não encontrado.");
const OK = { ok: true };

/** Em centavos. O limite de R$ 100 mil só segura erro de digitação. */
export function validarValor(centavos, minimo = 0) {
  if (!Number.isInteger(centavos) || centavos < minimo || centavos > 10_000_000) {
    throw invalido(minimo ? "Informe um valor maior que zero." : "Informe um valor válido.");
  }
  return centavos;
}

/**
 * Soma um período. Só conta como ganho o atendimento confirmado que já terminou; o que ainda vai
 * acontecer entra em `previsto`. Pedido sem resposta não entra em nenhum dos dois.
 * `porFora` são os ganhos que a Mari lançou sem agendamento: contam sempre, porque já foram feitos.
 */
export function somarPeriodo(agendamentos, despesas, porFora) {
  const totais = { ganhos: 0, previsto: 0, despesas: 0, lucro: 0, realizados: 0, marcados: 0, semValor: 0 };
  const servicos = new Map();
  /** Soma o valor aos ganhos e conta mais um trabalho daquele tipo. */
  function contarTrabalho(nome, valor) {
    totais.ganhos += valor;
    const s = servicos.get(nome) ?? { nome, quantidade: 0, ganhos: 0 };
    s.quantidade++;
    s.ganhos += valor;
    servicos.set(nome, s);
  }
  for (const a of agendamentos) {
    if (a.situacao !== "confirmado") continue;
    const valor = a.valorCentavos ?? 0;
    if (a.valorCentavos === null) totais.semValor++;
    if (!a.realizado) {
      totais.marcados++;
      totais.previsto += valor;
      continue;
    }
    totais.realizados++;
    contarTrabalho(a.servico, valor);
  }
  for (const g of porFora) contarTrabalho(g.servico, g.valorCentavos);
  for (const d of despesas) totais.despesas += d.valorCentavos;
  totais.lucro = totais.ganhos - totais.despesas;
  // O tipo mais feito vem primeiro; no empate, o que rendeu mais
  return { totais, servicos: [...servicos.values()].sort((a, b) => b.quantidade - a.quantidade || b.ganhos - a.ganhos) };
}

/** Tudo o que a aba Resumo mostra de um dia, de um mês ou de um período. */
export async function verResumo({ banco, url }) {
  const de = validarData(url.searchParams.get("de"), "Data inicial");
  const ate = validarData(url.searchParams.get("ate"), "Data final");
  if (ate < de) throw invalido("A data final precisa ser depois da inicial.");
  if (ate > somarDias(de, 365)) throw invalido("Escolha um período de até um ano.");

  // batch: quatro consultas em uma ida só ao banco
  const [marcados, gastos, folgas, avulsos] = await banco.batch([
    banco.prepare(
      `SELECT id, cliente, servico, data, inicio_min, fim_min, situacao, valor_centavos FROM agendamentos
       WHERE data BETWEEN ? AND ? AND situacao IN ('pendente', 'confirmado') ORDER BY data, inicio_min`,
    ).bind(de, ate),
    banco.prepare("SELECT * FROM despesas WHERE data BETWEEN ? AND ? ORDER BY data, id").bind(de, ate),
    banco.prepare("SELECT * FROM folgas WHERE data BETWEEN ? AND ? ORDER BY data, inicio_min").bind(de, ate),
    banco.prepare("SELECT * FROM ganhos WHERE data BETWEEN ? AND ? ORDER BY data, id").bind(de, ate),
  ]);
  // Daqui para baixo, troca os nomes do banco (inicio_min, em minutos) pelos da tela (inicio, "09:30")
  const agora = agoraEmSaoPaulo();
  const agendamentos = marcados.results.map((a) => ({
    id: a.id, cliente: a.cliente, servico: a.servico, data: a.data, inicio: paraHora(a.inicio_min), fim: paraHora(a.fim_min),
    situacao: a.situacao, valorCentavos: a.valor_centavos,
    realizado: a.situacao === "confirmado" && (a.data < agora.data || (a.data === agora.data && a.fim_min <= agora.minutos)),
  }));
  const despesas = gastos.results.map((d) => ({ id: d.id, data: d.data, descricao: d.descricao, valorCentavos: d.valor_centavos }));
  const porFora = avulsos.results.map((g) => ({
    id: g.id, data: g.data, servico: g.servico, valorCentavos: g.valor_centavos, observacao: g.observacao,
  }));
  return {
    ...somarPeriodo(agendamentos, despesas, porFora), agendamentos, porFora, despesas,
    folgas: folgas.results.map((f) => ({ id: f.id, data: f.data, inicio: paraHora(f.inicio_min), fim: paraHora(f.fim_min) })),
  };
}

/** Quanto a cliente pagou de verdade. `null` volta a ficar sem valor. */
export async function mudarValor({ banco, request, id }) {
  const { valorCentavos } = await lerJson(request);
  const valor = valorCentavos === null ? null : validarValor(valorCentavos);
  const { meta } = await banco.prepare("UPDATE agendamentos SET valor_centavos = ? WHERE id = ? AND situacao = 'confirmado'")
    .bind(valor, id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Ganhos por fora: serviços feitos sem passar pela agenda ----
/** Confere o que chegou e devolve na ordem das colunas, pronto para o .bind(). Serve para criar e editar. */
async function lerGanho(request) {
  const corpo = await lerJson(request);
  const data = validarData(corpo.data);
  // Só o que já aconteceu: serviço futuro se marca na Agenda, para ocupar o horário
  if (data > agoraEmSaoPaulo().data) throw invalido("Use o dia em que o serviço foi feito. Para um dia que ainda não chegou, marque a cliente na Agenda.");
  const observacao = corpo.observacao ?? null;
  return [
    data, validarTexto(corpo.servico, "Tipo de serviço", 2, 60), validarValor(corpo.valorCentavos, 1),
    observacao === null ? null : validarTexto(observacao, "Observação", 1, 200),
  ];
}

export async function criarGanho({ banco, request }) {
  const { meta } = await banco.prepare("INSERT INTO ganhos (data, servico, valor_centavos, observacao) VALUES (?, ?, ?, ?)")
    .bind(...await lerGanho(request)).run();
  return { id: meta.last_row_id };
}

export async function editarGanho({ banco, request, id }) {
  const { meta } = await banco.prepare("UPDATE ganhos SET data = ?, servico = ?, valor_centavos = ?, observacao = ? WHERE id = ?")
    .bind(...await lerGanho(request), id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

export async function apagarGanho({ banco, id }) {
  const { meta } = await banco.prepare("DELETE FROM ganhos WHERE id = ?").bind(id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

// ---- Despesas ----
/** Como lerGanho(). */
async function lerDespesa(request) {
  const corpo = await lerJson(request);
  return [validarData(corpo.data), validarTexto(corpo.descricao, "Descrição", 2, 80), validarValor(corpo.valorCentavos, 1)];
}

export async function criarDespesa({ banco, request }) {
  const { meta } = await banco.prepare("INSERT INTO despesas (data, descricao, valor_centavos) VALUES (?, ?, ?)")
    .bind(...await lerDespesa(request)).run();
  return { id: meta.last_row_id };
}

export async function editarDespesa({ banco, request, id }) {
  const { meta } = await banco.prepare("UPDATE despesas SET data = ?, descricao = ?, valor_centavos = ? WHERE id = ?")
    .bind(...await lerDespesa(request), id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}

export async function apagarDespesa({ banco, id }) {
  const { meta } = await banco.prepare("DELETE FROM despesas WHERE id = ?").bind(id).run();
  if (!meta.changes) throw naoEncontrado();
  return OK;
}
