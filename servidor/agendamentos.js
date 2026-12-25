// Gravação de agendamentos, usada pelo site e pelo painel.
import { ErroDoPedido, invalido } from "./validacao.js";

export const lerConfiguracao = (banco) => banco.prepare("SELECT * FROM configuracao WHERE id = 1").first();

/** Só valem os serviços ativos. */
export async function buscarServico(banco, id) {
  const servico = await banco.prepare("SELECT id, nome, duracao_min, preco_centavos FROM servicos WHERE ativo = 1 AND id = ?").bind(id).first();
  if (!servico) throw invalido("Esse serviço não está mais disponível.");
  return servico;
}

// Os gatilhos do banco devolvem estes códigos; aqui eles ganham status HTTP e mensagem para a tela
const ERROS_DO_BANCO = {
  horario_ocupado: [409, "Esse horário acabou de ser reservado. Escolha outro."],
  muitos_pedidos: [429, "Você já tem pedidos aguardando a resposta da Mari."],
  mudanca_invalida: [409, "Esse agendamento já foi respondido ou cancelado."],
};
export function traduzirErroDoBanco(erro) {
  const codigo = Object.keys(ERROS_DO_BANCO).find((c) => String(erro?.message).includes(c));
  return codigo ? new ErroDoPedido(ERROS_DO_BANCO[codigo][0], codigo, ERROS_DO_BANCO[codigo][1]) : erro;
}

/** Quem recusa horário ocupado é o banco (veja os gatilhos em banco/migracoes). */
async function gravar(banco, { cliente, telefone, servico, data, inicio, intervalo }, origem, situacao) {
  const id = crypto.randomUUID();
  const fim = inicio + servico.duracao_min;
  if (fim > 1440) throw invalido("O atendimento passaria da meia-noite.");
  try {
    await banco.prepare(
      `INSERT INTO agendamentos (id, cliente, telefone, servico, data, inicio_min, fim_min, livre_em_min, situacao, origem, valor_centavos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, cliente, telefone, servico.nome, data, inicio, fim, fim + intervalo, situacao, origem, servico.preco_centavos).run();
  } catch (erro) {
    throw traduzirErroDoBanco(erro);
  }
  return id;
}

// A situação é fixa em cada caminho: nada que venha do site chega a escolhê-la.
export const gravarPedidoDoSite = (banco, dados) => gravar(banco, dados, "site", "pendente");
export const gravarLancamentoDaMari = (banco, dados) => gravar(banco, dados, "mari", "confirmado");
