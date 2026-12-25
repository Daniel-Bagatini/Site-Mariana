-- Limite de tentativas: segura quem insiste demais na entrada do painel ou no envio de pedidos.
CREATE TABLE tentativas (
  chave TEXT PRIMARY KEY, -- resumo do endereço de internet; o endereço em si não é guardado
  total INTEGER NOT NULL,
  expira_em TEXT NOT NULL
);
