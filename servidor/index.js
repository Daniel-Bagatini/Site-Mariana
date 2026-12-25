// Entrada da API. Os arquivos do site são entregues direto pela Cloudflare, sem passar por aqui.
import * as painel from "./painel.js";
import * as publico from "./publico.js";
import { exigirMari } from "./sessao.js";
import { ErroDoPedido } from "./validacao.js";

const ROTAS_PUBLICAS = {
  "GET /api/site": publico.verSite,
  "GET /api/horarios": publico.verHorarios,
  "POST /api/pedidos": publico.criarPedido,
};

const ROTAS_DO_PAINEL = {
  "GET /api/painel/agendamentos": painel.listarAgendamentos,
  "POST /api/painel/agendamentos": painel.lancarAgendamento,
  "PUT /api/painel/agendamentos/:id": painel.mudarSituacao,
  "GET /api/painel/folgas": painel.listarFolgas,
  "POST /api/painel/folgas": painel.criarFolga,
  "DELETE /api/painel/folgas/:id": painel.apagarFolga,
  "GET /api/painel/servicos": painel.listarServicos,
  "POST /api/painel/servicos": painel.criarServico,
  "PUT /api/painel/servicos/:id": painel.editarServico,
  "GET /api/painel/expediente": painel.verExpediente,
  "PUT /api/painel/expediente": painel.trocarExpediente,
  "GET /api/painel/configuracao": painel.verConfiguracao,
  "PUT /api/painel/configuracao": painel.trocarConfiguracao,
};

const responder = (dados, status = 200) => Response.json(dados, {
  status,
  headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
});

/** Acha a função da rota e a executa. Os erros sobem para fetch(), que os transforma em resposta. */
async function atender(request, env) {
  const url = new URL(request.url);
  const contexto = { request, env, url, banco: env.BANCO };
  let rota;

  if (url.pathname.startsWith("/api/painel/")) {
    // Antes de procurar a rota: sem acesso, nem dá para saber o que existe
    await exigirMari(contexto);
    // "/api/painel/folgas/7" vira a base "/api/painel/folgas" e o id "7"
    const [, base, id] = /^(\/api\/painel\/[a-z]+)(?:\/([\w-]{1,40}))?$/.exec(url.pathname) ?? [];
    contexto.id = id;
    rota = ROTAS_DO_PAINEL[`${request.method} ${base}${id ? "/:id" : ""}`];
  } else {
    rota = ROTAS_PUBLICAS[`${request.method} ${url.pathname}`];
  }

  if (!rota) throw new ErroDoPedido(404, "nao_encontrado", "Não encontrado.");
  return responder(await rota(contexto), request.method === "POST" ? 201 : 200);
}

export default {
  async fetch(request, env) {
    try {
      return await atender(request, env);
    } catch (erro) {
      if (erro instanceof ErroDoPedido) return responder({ erro: erro.codigo, mensagem: erro.message }, erro.status);
      // Erro inesperado: o detalhe fica só no registro, nunca na resposta
      console.error(erro);
      return responder({ erro: "erro_interno", mensagem: "Algo deu errado. Tente de novo em instantes." }, 500);
    }
  },
};
