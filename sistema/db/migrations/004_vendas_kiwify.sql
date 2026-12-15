CREATE TABLE IF NOT EXISTS vendas_kiwify (
  id                  serial PRIMARY KEY,
  evento              text NOT NULL,
  kiwify_order_id     text NOT NULL,
  kiwify_product_id   text,
  apostila_id         integer REFERENCES apostilas(id) ON DELETE SET NULL,
  comprador_email     text,
  comprador_nome      text,
  valor               numeric(10,2),
  moeda               text,
  status              text,
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb,
  recebido_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kiwify_order_id, evento)
);
CREATE INDEX IF NOT EXISTS vendas_kiwify_apostila_idx ON vendas_kiwify(apostila_id);
ALTER TABLE vendas_kiwify ENABLE ROW LEVEL SECURITY;
