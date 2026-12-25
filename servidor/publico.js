// Parte aberta da API: serviços, horários livres e envio de pedidos. Nunca devolve dados de clientes.
import { buscarServico, gravarPedidoDoSite, lerConfiguracao } from "./agendamentos.js";
import { agoraEmSaoPaulo, iniciosDoDia, iniciosLivres, paraHora, somarDias, ultimoDiaAberto } from "./horarios.js";
import { limitarTentativas } from "./limite.js";
import { conferirTurnstile } from "./turnstile.js";
import {
  ErroDoPedido, lerJson, validarData, validarHora, validarServico, validarTelefone, validarTexto,
} from "./validacao.js";

/** O que a página precisa para começar. */
export async function verSite({ banco, env }) {
  const [configuracao, servicos] = await Promise.all([
    lerConfiguracao(banco),
    banco.prepare("SELECT id, nome, duracao_min, preco_centavos FROM servicos WHERE ativo = 1 ORDER BY id").all(),
  ]);
  const hoje = agoraEmSaoPaulo().data;
  return {
    hoje,
    ultimoDia: ultimoDiaAberto(hoje, configuracao.meses_abertos),
    whatsapp: configuracao.whatsapp,
    turnstile: env.TURNSTILE_CHAVE_DO_SITE,
    prazoCancelamentoHoras: configuracao.prazo_cancelamento_horas,
    // O preço vai como está: vazio (null) quer dizer que a Mari ainda não decidiu, e a tela resolve como mostrar
    servicos: servicos.results.map((s) => ({
      id: s.id, nome: s.nome, duracaoMin: s.duracao_min, precoCentavos: s.preco_centavos,
    })),
  };
}

/** Lê a agenda entre duas datas, sem tocar em nome ou telefone. Devolve uma função que dá cada dia. */
async function lerAgenda(banco, de, ate) {
  const [expediente, folgas, ocupados] = await banco.batch([
    banco.prepare("SELECT * FROM expediente"),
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

/** `grade`: horários por dia da semana. `dias`: só os livres, por data. */
export async function verHorarios({ banco, url }) {
  const id = validarServico(Number(url.searchParams.get("servico")));
  const [servico, configuracao] = await Promise.all([buscarServico(banco, id), lerConfiguracao(banco)]);

  const agora = agoraEmSaoPaulo();
  const ate = ultimoDiaAberto(agora.data, configuracao.meses_abertos);
  const agendaDo = await lerAgenda(banco, agora.data, ate);
  const duracao = servico.duracao_min;

  // Todos os horários de cada dia da semana, para o site mostrar os indisponíveis apagados
  const grade = Object.fromEntries(agendaDo(agora.data).expediente.map((e) =>
    [e.dia_semana, iniciosDoDia(e, configuracao.passo_min).map(paraHora)]));
  const dias = {};
  for (let data = agora.data; data <= ate; data = somarDias(data, 1)) {
    const livres = iniciosLivres({ data, duracao, agora, configuracao, ...agendaDo(data) });
    if (livres.length) dias[data] = livres.map(paraHora);
  }
  return { grade, dias };
}

/** Recebe o pedido da cliente. A situação não é lida do corpo: sempre nasce pendente. */
export async function criarPedido(contexto) {
  const { banco, env, request } = contexto;
  const corpo = await lerJson(request);
  const idDoServico = validarServico(corpo.servico);
  const data = validarData(corpo.data);
  const inicio = validarHora(corpo.hora);
  const cliente = validarTexto(corpo.nome, "Nome", 2, 80);
  const telefone = validarTelefone(corpo.telefone);
  // Depois da validação, que é barata, e antes de consultar o banco
  await limitarTentativas(contexto, "pedido", 20, 60);
  await conferirTurnstile(env, corpo.turnstile);

  const [servico, configuracao, agendaDo] = await Promise.all([
    buscarServico(banco, idDoServico), lerConfiguracao(banco), lerAgenda(banco, data, data),
  ]);
  const agora = agoraEmSaoPaulo();
  // Recalcula tudo: o que a tela mostrava pode ter mudado ou sido adulterado
  const livres = iniciosLivres({ data, duracao: servico.duracao_min, agora, configuracao, ...agendaDo(data) });
  if (!livres.includes(inicio)) {
    throw new ErroDoPedido(409, "horario_ocupado", "Esse horário não está mais livre. Escolha outro.");
  }

  // Se outra cliente gravou neste meio-tempo, o banco recusa aqui e a resposta também é 409
  await gravarPedidoDoSite(banco, {
    cliente, telefone, servico, data, inicio, intervalo: configuracao.intervalo_min,
  });
  return {
    situacao: "pendente",
    mensagem: "Pedido enviado. Aguarde a confirmação da Mari.",
  };
}
