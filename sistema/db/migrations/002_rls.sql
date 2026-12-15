-- Supabase expõe o schema public via PostgREST (chave anon). Estas tabelas são internas:
-- RLS ligada SEM políticas = anon/authenticated não leem nada. O backend usa conexão direta/service role (ignora RLS).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fontes','editais','cargos','disciplinas','cargo_disciplinas','topicos','apostilas','resumos',
                           'questoes','plano_estudos','geracoes_log','anuncios','produtos_kiwify','_migrations']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
