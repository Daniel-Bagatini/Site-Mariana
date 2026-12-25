-- Serviços que a Mari fez sem passar pela agenda. Ficam separados dos agendamentos porque não têm
-- cliente nem horário, e não podem ocupar vaga no site.
CREATE TABLE ganhos (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  -- Nome copiado, como nos agendamentos: mudar o serviço depois não altera o que já foi feito
  servico TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos BETWEEN 1 AND 10000000),
  observacao TEXT
);
CREATE INDEX ganhos_data ON ganhos (data);
