-- DADOS DE TESTE, só para o banco local. Não são os serviços nem os horários reais da Mari.
DELETE FROM servicos;
DELETE FROM expediente;
UPDATE configuracao SET intervalo_min = 10 WHERE id = 1;

INSERT INTO servicos (nome, duracao_min) VALUES
  ('Teste: serviço curto', 30),
  ('Teste: serviço médio', 60),
  ('Teste: serviço longo', 120);

INSERT INTO expediente (dia_semana, inicio_min, fim_min) VALUES
  (1, 540, 720), (1, 840, 1020),
  (2, 540, 720), (2, 840, 1020),
  (3, 540, 720), (3, 840, 1020),
  (4, 540, 720), (4, 840, 1020),
  (5, 540, 720), (5, 840, 1020),
  (6, 540, 780);
