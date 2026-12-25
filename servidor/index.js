// Entrada do servidor. Tudo passa por aqui, menos imagens, estilos e scripts do site, que a
// Cloudflare entrega direto (veja "_routes.json" em ferramentas/montar.js).
import * as acesso from "./acesso.js";
import * as financeiro from "./financeiro.js";
import { limitarTentativas } from "./limite.js";
import { servirPainel, servirSite } from "./paginas.js";
import * as painel from "./painel.js";
import * as publico from "./publico.js";
import { conferirOrigem, exigirMari } from "./sessao.js";
import { ErroDoPedido } from "./validacao.js";

const ROTAS_PUBLICAS = {
  "GET /api/site": publico.verSite,
  "GET /api/horarios": publico.verHorarios,
  "POST /api/pedidos": publico.criarPedido,
};

// Abertas por necessidade: servem justamente para quem ainda não entrou
const ROTAS_DE_ENTRADA = {
  "POST /api/acesso/entrar/opcoes": acesso.opcoesParaEntrar,
  "POST /api/acesso/entrar": acesso.entrar,
  "POST /api/acesso/cadastrar/opcoes": acesso.opcoesParaCadastrar,
  "POST /api/acesso/cadastrar": acesso.cadastrar,
};

const ROTAS_DO_PAINEL = {
  "GET /api/painel/agendamentos": painel.listarAgendamentos,
  "POST /api/painel/agendamentos": painel.lancarAgendamento,
  "PUT /api/painel/agendamentos/:id": painel.mudarSituacao,
  "PUT /api/painel/valores/:id": financeiro.mudarValor, // o id é o do agendamento
  "GET /api/painel/resumo": financeiro.verResumo,
  "POST /api/painel/ganhos": financeiro.criarGanho,
  "PUT /api/painel/ganhos/:id": financeiro.editarGanho,
  "DELETE /api/painel/ganhos/:id": financeiro.apagarGanho,
  "POST /api/painel/despesas": financeiro.criarDespesa,
  "PUT /api/painel/despesas/:id": financeiro.editarDespesa,
  "DELETE /api/painel/despesas/:id": financeiro.apagarDespesa,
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
  "GET /api/painel/acessos": acesso.listarAcessos,
  "DELETE /api/painel/acessos/:id": acesso.apagarAcesso,
  "POST /api/painel/convites": acesso.criarConvite,
  "POST /api/painel/sair": acesso.sair,
};

function responder(dados, status = 200) {
  const resposta = dados instanceof Response ? dados : Response.json(dados, { status });
  resposta.headers.set("cache-control", "no-store");
  resposta.headers.set("x-content-type-options", "nosniff");
  return resposta;
}

/** Acha a função da rota e a executa. Os erros sobem para fetch(), que os transforma em resposta. */
async function atender(request, env, url) {
  const contexto = { request, env, url, banco: env.BANCO };
  let rota;

  if (url.pathname.startsWith("/api/painel/")) {
    // Antes de procurar a rota: sem acesso, nem dá para saber o que existe
    contexto.sessao = await exigirMari(contexto);
    // "/api/painel/folgas/7" vira a base "/api/painel/folgas" e o id "7"
    const [, base, id] = /^(\/api\/painel\/[a-z]+)(?:\/([\w-]{1,40}))?$/.exec(url.pathname) ?? [];
    contexto.id = id;
    rota = ROTAS_DO_PAINEL[`${request.method} ${base}${id ? "/:id" : ""}`];
  } else if (url.pathname.startsWith("/api/acesso/")) {
    conferirOrigem(request, url);
    await limitarTentativas(contexto, "acesso", 40, 10);
    rota = ROTAS_DE_ENTRADA[`${request.method} ${url.pathname}`];
  } else {
    rota = ROTAS_PUBLICAS[`${request.method} ${url.pathname}`];
  }

  if (!rota) throw new ErroDoPedido(404, "nao_encontrado", "Não encontrado.");
  return responder(await rota(contexto), request.method === "POST" ? 201 : 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // O Pages mantém no ar um endereço extra para cada versão publicada. Todos levam ao oficial,
    // para uma versão antiga não continuar recebendo pedidos.
    if (env.ENDERECO && url.hostname !== env.ENDERECO) {
      url.hostname = env.ENDERECO;
      return Response.redirect(url, 308);
    }
    try {
      if (/^\/painel(\/|$)/.test(url.pathname)) return await servirPainel(request, env, url);
      if (url.pathname.startsWith("/api/")) return await atender(request, env, url);
      return await servirSite(request, env, url);
    } catch (erro) {
      if (erro instanceof ErroDoPedido) return responder({ erro: erro.codigo, mensagem: erro.message }, erro.status);
      // Erro inesperado: o detalhe fica só no registro, nunca na resposta
      console.error(erro);
      return responder({ erro: "erro_interno", mensagem: "Algo deu errado. Tente de novo em instantes." }, 500);
    }
  },
};
