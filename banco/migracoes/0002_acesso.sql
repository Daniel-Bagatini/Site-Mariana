-- Entrada da Mari no painel, por passkey (digital, rosto ou bloqueio de tela).
-- Não existe senha: o aparelho guarda uma chave secreta, e aqui fica só a parte pública dela,
-- que serve para conferir assinaturas, mas não para entrar.

DROP TABLE sessoes;

-- Um por passkey cadastrada
CREATE TABLE acessos (
  id INTEGER PRIMARY KEY,
  credencial TEXT NOT NULL UNIQUE,
  chave_publica TEXT NOT NULL,
  contador INTEGER NOT NULL,
  nome TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  usado_em TEXT
);

-- Quem está com o painel aberto. Apagar o acesso derruba as sessões dele na hora.
CREATE TABLE sessoes (
  codigo_hash TEXT PRIMARY KEY, -- só o resumo (SHA-256): quem lesse o banco não conseguiria entrar
  acesso_id INTEGER NOT NULL REFERENCES acessos (id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);

-- Só com convite se cadastra um aparelho. Vale uma vez e tem prazo.
CREATE TABLE convites (
  codigo_hash TEXT PRIMARY KEY,
  expira_em TEXT NOT NULL
);

-- Número sorteado que o aparelho assina para entrar. Vale uma vez, para uma assinatura
-- capturada não poder ser reaproveitada.
CREATE TABLE desafios (
  desafio TEXT PRIMARY KEY,
  uso TEXT NOT NULL CHECK (uso IN ('entrar', 'cadastrar')),
  expira_em TEXT NOT NULL
);

-- A mesma folga não entra duas vezes
CREATE UNIQUE INDEX folgas_sem_repetir ON folgas (data, inicio_min, fim_min);
