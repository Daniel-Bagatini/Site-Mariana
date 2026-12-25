-- Ponto de partida do banco. Rodar só na primeira vez: apaga os serviços e o expediente atuais.
-- Depois, quem muda isso é a Mari, pelo painel.
DELETE FROM servicos;
DELETE FROM expediente;

INSERT INTO servicos (nome, duracao_min) VALUES
  ('Esmaltação tradicional', 60),
  ('Esmaltação em gel', 90),
  ('Alongamento e esmaltação em gel', 150),
  ('Banho em gel e esmaltação em gel', 120);

-- Último início às 18h e almoço das 12h às 13h: definidos.
-- A CONFIRMAR com a Mari antes de publicar: início às 9h e atendimento de segunda a sábado.
INSERT INTO expediente (dia_semana, inicio_min, ultimo_inicio_min, almoco_inicio_min, almoco_fim_min) VALUES
  (1, 540, 1080, 720, 780),
  (2, 540, 1080, 720, 780),
  (3, 540, 1080, 720, 780),
  (4, 540, 1080, 720, 780),
  (5, 540, 1080, 720, 780),
  (6, 540, 1080, 720, 780);
