-- Horas são guardadas em minutos desde a meia-noite (9h = 540) e datas como
-- "AAAA-MM-DD", sempre no horário de São Paulo.

CREATE TABLE configuracao (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  intervalo_min INTEGER NOT NULL DEFAULT 0 CHECK (intervalo_min BETWEEN 0 AND 240),
  passo_min INTEGER NOT NULL DEFAULT 30 CHECK (passo_min BETWEEN 5 AND 240),
  meses_abertos INTEGER NOT NULL DEFAULT 3 CHECK (meses_abertos BETWEEN 1 AND 12),
  -- Vazios até a Mari definir; o site só mostra quando existirem
  whatsapp TEXT,
  prazo_cancelamento_horas INTEGER CHECK (prazo_cancelamento_horas BETWEEN 0 AND 720)
);
INSERT INTO configuracao (id) VALUES (1);

CREATE TABLE servicos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  duracao_min INTEGER NOT NULL CHECK (duracao_min BETWEEN 5 AND 720),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
);

-- Um dia sem linha aqui é dia sem atendimento
CREATE TABLE expediente (
  dia_semana INTEGER PRIMARY KEY CHECK (dia_semana BETWEEN 0 AND 6), -- 0 = domingo
  inicio_min INTEGER NOT NULL CHECK (inicio_min >= 0),
  -- Hora em que a última cliente pode começar; o serviço pode terminar depois
  ultimo_inicio_min INTEGER NOT NULL CHECK (ultimo_inicio_min < 1440),
  almoco_inicio_min INTEGER,
  almoco_fim_min INTEGER,
  CHECK (inicio_min <= ultimo_inicio_min),
  CHECK ((almoco_inicio_min IS NULL AND almoco_fim_min IS NULL)
    OR (almoco_inicio_min >= 0 AND almoco_inicio_min < almoco_fim_min AND almoco_fim_min <= 1440))
);

-- Dia inteiro = de 0 a 1440
CREATE TABLE folgas (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  inicio_min INTEGER NOT NULL DEFAULT 0 CHECK (inicio_min >= 0),
  fim_min INTEGER NOT NULL DEFAULT 1440 CHECK (fim_min <= 1440),
  CHECK (inicio_min < fim_min)
);
CREATE INDEX folgas_data ON folgas (data);

CREATE TABLE agendamentos (
  id TEXT PRIMARY KEY,
  cliente TEXT NOT NULL,
  telefone TEXT NOT NULL,
  -- Nome copiado: mudar o serviço depois não altera o que já foi marcado
  servico TEXT NOT NULL,
  data TEXT NOT NULL,
  inicio_min INTEGER NOT NULL CHECK (inicio_min >= 0),
  fim_min INTEGER NOT NULL CHECK (fim_min <= 1440),
  -- Fim do serviço mais o intervalo que valia quando o horário foi reservado
  livre_em_min INTEGER NOT NULL,
  situacao TEXT NOT NULL CHECK (situacao IN ('pendente', 'confirmado', 'recusado', 'cancelado')),
  origem TEXT NOT NULL CHECK (origem IN ('site', 'mari')),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (inicio_min < fim_min AND fim_min <= livre_em_min)
);
CREATE INDEX agendamentos_data ON agendamentos (data);
CREATE INDEX agendamentos_pendentes ON agendamentos (telefone) WHERE situacao = 'pendente';

-- Só o resumo (SHA-256) do código de acesso é guardado
CREATE TABLE sessoes (
  codigo_hash TEXT PRIMARY KEY,
  expira_em TEXT NOT NULL
);

-- ---- Regras garantidas pelo próprio banco ----

-- Pedido feito pelo site só entra como pendente
CREATE TRIGGER pedido_do_site_entra_pendente
BEFORE INSERT ON agendamentos
WHEN NEW.origem = 'site' AND NEW.situacao <> 'pendente'
BEGIN
  SELECT RAISE(ABORT, 'site_so_solicita');
END;

-- Pendentes e confirmados ocupam o horário. O D1 grava um por vez, então o
-- segundo de dois pedidos simultâneos sempre enxerga o primeiro.
CREATE TRIGGER horario_sem_sobreposicao
BEFORE INSERT ON agendamentos
WHEN NEW.situacao IN ('pendente', 'confirmado') AND EXISTS (
  SELECT 1 FROM agendamentos a
  WHERE a.data = NEW.data
    AND a.situacao IN ('pendente', 'confirmado')
    AND a.inicio_min < NEW.livre_em_min
    AND NEW.inicio_min < a.livre_em_min
)
BEGIN
  SELECT RAISE(ABORT, 'horario_ocupado');
END;

-- Cobre a folga marcada no instante em que a cliente envia o pedido
CREATE TRIGGER pedido_do_site_fora_da_folga
BEFORE INSERT ON agendamentos
WHEN NEW.origem = 'site' AND EXISTS (
  SELECT 1 FROM folgas f
  WHERE f.data = NEW.data AND f.inicio_min < NEW.fim_min AND NEW.inicio_min < f.fim_min
)
BEGIN
  SELECT RAISE(ABORT, 'horario_ocupado');
END;

-- Evita que uma pessoa sozinha trave a agenda inteira
CREATE TRIGGER pedidos_por_telefone
BEFORE INSERT ON agendamentos
WHEN NEW.origem = 'site' AND (
  SELECT COUNT(*) FROM agendamentos WHERE telefone = NEW.telefone AND situacao = 'pendente'
) >= 3
BEGIN
  SELECT RAISE(ABORT, 'muitos_pedidos');
END;

-- Recusado e cancelado são definitivos: o horário já pode ser de outra pessoa
CREATE TRIGGER situacao_so_avanca
BEFORE UPDATE OF situacao ON agendamentos
WHEN NOT (
  (OLD.situacao = 'pendente' AND NEW.situacao IN ('confirmado', 'recusado', 'cancelado'))
  OR (OLD.situacao = 'confirmado' AND NEW.situacao = 'cancelado')
)
BEGIN
  SELECT RAISE(ABORT, 'mudanca_invalida');
END;

-- Para mudar o horário, cancela-se e lança-se outro
CREATE TRIGGER horario_nao_muda
BEFORE UPDATE OF data, inicio_min, fim_min, livre_em_min, origem ON agendamentos
BEGIN
  SELECT RAISE(ABORT, 'horario_nao_muda');
END;
