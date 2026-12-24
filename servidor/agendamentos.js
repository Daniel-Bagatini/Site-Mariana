// Gravação de agendamentos, usada pelo site e pelo painel.
import { ErroDoPedido, invalido } from "./validacao.js";

export const lerConfiguracao = (banco) => banco.prepare("SELECT * FROM configuracao WHERE id = 1").first();

/** Busca os serviços na ordem pedida. Só valem os ativos. */
export async function buscarServicos(banco, ids) {
  const { results } = await banco
    .prepare(`SELECT id, nome, duracao_min FROM servicos WHERE ativo = 1 AND id IN (${ids.map(() => "?").join(", ")})`)
    .bind(...ids).all();
  const porId = new Map(results.map((s) => [s.id, s]));
  if (porId.size !== ids.length) throw invalido("Um dos serviços escolhidos não está mais disponível.");
  return ids.map((id) => porId.get(id));
}

export const somarDuracao = (servicos) => servicos.reduce((total, s) => total + s.duracao_min, 0);

const ERROS_DO_BANCO = {
  horario_ocupado: [409, "Esse horário acabou de ser reservado. Escolha outro."],
  muitos_pedidos: [429, "Você já tem pedidos aguardando a resposta da Mari."],
  mudanca_invalida: [409, "Esse agendamento já foi respondido ou cancelado."],
};
export function traduzirErroDoBanco(erro) {
  const codigo = Object.keys(ERROS_DO_BANCO).find((c) => String(erro?.message).includes(c));
  return codigo ? new ErroDoPedido(ERROS_DO_BANCO[codigo][0], codigo, ERROS_DO_BANCO[codigo][1]) : erro;
}

/**
 * Grava o agendamento e seus serviços de uma vez: ou entra tudo, ou nada.
 * Quem recusa horário ocupado é o banco (veja os gatilhos em banco/migracoes).
 */
async function gravar(banco, { cliente, telefone, data, inicio, servicos, intervalo }, origem, situacao) {
  const id = crypto.randomUUID();
  const fim = inicio + somarDuracao(servicos);
  if (fim > 1440) throw invalido("O atendimento passaria da meia-noite.");
  try {
    await banco.batch([
      banco.prepare(
        `INSERT INTO agendamentos (id, cliente, telefone, data, inicio_min, fim_min, livre_em_min, situacao, origem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, cliente, telefone, data, inicio, fim, fim + intervalo, situacao, origem),
      ...servicos.map((s, i) => banco.prepare(
        "INSERT INTO agendamento_servicos (agendamento_id, posicao, nome, duracao_min) VALUES (?, ?, ?, ?)",
      ).bind(id, i, s.nome, s.duracao_min)),
    ]);
  } catch (erro) {
    throw traduzirErroDoBanco(erro);
  }
  return id;
}

// A situação é fixa em cada caminho: nada que venha do site chega a escolhê-la.
export const gravarPedidoDoSite = (banco, dados) => gravar(banco, dados, "site", "pendente");
export const gravarLancamentoDaMari = (banco, dados) => gravar(banco, dados, "mari", "confirmado");
