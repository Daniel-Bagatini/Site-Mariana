-- Ganhos e despesas. Dinheiro é guardado em centavos (R$ 45,50 = 4550): conta com vírgula perde
-- centavos no caminho.

-- Vazio = a Mari ainda não informou. Zero = de graça.
ALTER TABLE servicos ADD COLUMN preco_centavos INTEGER CHECK (preco_centavos BETWEEN 0 AND 10000000);

-- Copiado do serviço quando o horário é marcado: mudar o preço depois não altera o que já foi feito.
-- A Mari pode corrigir em cada atendimento (desconto, cobrança a mais).
ALTER TABLE agendamentos ADD COLUMN valor_centavos INTEGER CHECK (valor_centavos BETWEEN 0 AND 10000000);

CREATE TABLE despesas (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  descricao TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos BETWEEN 1 AND 10000000)
);
CREATE INDEX despesas_data ON despesas (data);
