// Parte aberta da API: serviços, horários livres e envio de pedidos. Nunca devolve dados de clientes.
import { buscarServicos, gravarPedidoDoSite, lerConfiguracao, somarDuracao } from "./agendamentos.js";
import { agoraEmSaoPaulo, iniciosLivres, paraHora, somarDias, ultimoDiaAberto } from "./horarios.js";
import { conferirTurnstile } from "./turnstile.js";
import {
  ErroDoPedido, invalido, lerJson, validarData, validarHora, validarListaDeServicos, validarTelefone, validarTexto,
} from "./validacao.js";

export async function verSite({ banco }) {
  const [configuracao, servicos] = await Promise.all([
    lerConfiguracao(banco),
    banco.prepare("SELECT id, nome, duracao_min FROM servicos WHERE ativo = 1 ORDER BY id").all(),
  ]);
  const hoje = agoraEmSaoPaulo().data;
  return {
    hoje,
    ultimoDia: ultimoDiaAberto(hoje, configuracao.meses_abertos),
    whatsapp: configuracao.whatsapp,
    prazoCancelamentoHoras: configuracao.prazo_cancelamento_horas,
    servicos: servicos.results.map((s) => ({ id: s.id, nome: s.nome, duracaoMin: s.duracao_min })),
  };
}

/** Lê a agenda entre duas datas, sem tocar em nome ou telefone. Devolve uma função que dá cada dia. */
async function lerAgenda(banco, de, ate) {
  const [expediente, folgas, ocupados] = await banco.batch([
    banco.prepare("SELECT dia_semana, inicio_min, fim_min FROM expediente"),
    banco.prepare("SELECT data, inicio_min, fim_min FROM folgas WHERE data BETWEEN ? AND ?").bind(de, ate),
    banco.prepare(
      `SELECT data, inicio_min, livre_em_min FROM agendamentos
       WHERE data BETWEEN ? AND ? AND situacao IN ('pendente', 'confirmado')`,
    ).bind(de, ate),
  ]);
  // Separar por dia uma vez só mantém a conta leve (o plano gratuito dá 10 ms de CPU)
  const folgasPorDia = Map.groupBy(folgas.results, (f) => f.data);
  const ocupadosPorDia = Map.groupBy(ocupados.results, (o) => o.data);
  return (data) => ({
    expediente: expediente.results,
    folgas: folgasPorDia.get(data) ?? [],
    ocupados: ocupadosPorDia.get(data) ?? [],
  });
}

export async function verHorarios({ banco, url }) {
  const lista = url.searchParams.get("servicos") ?? "";
  if (!/^\d{1,9}(,\d{1,9}){0,9}$/.test(lista)) throw invalido("Escolha pelo menos um serviço.");
  const ids = validarListaDeServicos(lista.split(",").map(Number));
  const [servicos, configuracao] = await Promise.all([buscarServicos(banco, ids), lerConfiguracao(banco)]);

  const agora = agoraEmSaoPaulo();
  const ate = ultimoDiaAberto(agora.data, configuracao.meses_abertos);
  const agendaDo = await lerAgenda(banco, agora.data, ate);
  const duracao = somarDuracao(servicos);

  const dias = {};
  for (let data = agora.data; data <= ate; data = somarDias(data, 1)) {
    const livres = iniciosLivres({ data, duracao, agora, configuracao, ...agendaDo(data) });
    if (livres.length) dias[data] = livres.map(paraHora);
  }
  return { duracaoMin: duracao, dias };
}

export async function criarPedido({ banco, env, request }) {
  const corpo = await lerJson(request);
  const ids = validarListaDeServicos(corpo.servicos);
  const data = validarData(corpo.data);
  const inicio = validarHora(corpo.hora);
  const cliente = validarTexto(corpo.nome, "Nome", 2, 80);
  const telefone = validarTelefone(corpo.telefone);
  await conferirTurnstile(env, corpo.turnstile);

  const [servicos, configuracao, agendaDo] = await Promise.all([
    buscarServicos(banco, ids), lerConfiguracao(banco), lerAgenda(banco, data, data),
  ]);
  const agora = agoraEmSaoPaulo();
  const livres = iniciosLivres({ data, duracao: somarDuracao(servicos), agora, configuracao, ...agendaDo(data) });
  if (!livres.includes(inicio)) {
    throw new ErroDoPedido(409, "horario_ocupado", "Esse horário não está mais livre. Escolha outro.");
  }

  await gravarPedidoDoSite(banco, {
    cliente, telefone, data, inicio, servicos, intervalo: configuracao.intervalo_min,
  });
  return {
    situacao: "pendente",
    mensagem: "Pedido enviado. Aguarde a confirmação da Mari.",
  };
}
