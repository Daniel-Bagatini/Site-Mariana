// Funções usadas pela tela de entrada e pelo painel.

/** Cria um elemento. textContent, e não innerHTML: nome de cliente nunca vira código. */
export function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

/** Chama a API. Devolve os dados ou lança um erro com `codigo` e uma mensagem que pode ir para a tela. */
export async function chamarApi(metodo, caminho, corpo) {
  let resposta, dados;
  try {
    resposta = await fetch(`/api/${caminho}`, {
      method: metodo,
      headers: corpo === undefined ? {} : { "content-type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    dados = await resposta.json();
  } catch {
    throw Object.assign(new Error("Sem conexão. Confira a internet e tente de novo."), { codigo: "sem_conexao" });
  }
  if (!resposta.ok) throw Object.assign(new Error(dados.mensagem), { codigo: dados.erro });
  return dados;
}
