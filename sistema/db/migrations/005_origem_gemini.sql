ALTER TABLE resumos  DROP CONSTRAINT IF EXISTS resumos_origem_check;
ALTER TABLE resumos  ADD  CONSTRAINT resumos_origem_check  CHECK (origem IN ('claude','gemini','mock','manual','agente'));
ALTER TABLE questoes DROP CONSTRAINT IF EXISTS questoes_origem_check;
ALTER TABLE questoes ADD  CONSTRAINT questoes_origem_check CHECK (origem IN ('claude','gemini','mock','manual','agente'));
