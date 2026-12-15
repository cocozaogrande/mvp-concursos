-- Conteúdo redigido pelo agente (Claude) em sessão, sem chamada à API: rastreável como 'agente'.
ALTER TABLE resumos  DROP CONSTRAINT IF EXISTS resumos_origem_check;
ALTER TABLE resumos  ADD  CONSTRAINT resumos_origem_check  CHECK (origem IN ('claude','mock','manual','agente'));
ALTER TABLE questoes DROP CONSTRAINT IF EXISTS questoes_origem_check;
ALTER TABLE questoes ADD  CONSTRAINT questoes_origem_check CHECK (origem IN ('claude','mock','manual','agente'));
