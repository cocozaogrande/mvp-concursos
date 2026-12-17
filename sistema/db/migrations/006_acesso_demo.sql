-- Acesso fixo de demonstração (dono do negócio): deixa dono@resumix.com sempre liberado
-- em /estudar, sem depender de uma compra real na Kiwify.
INSERT INTO vendas_kiwify (evento, kiwify_order_id, apostila_id, comprador_email, comprador_nome, status, payload, recebido_em)
SELECT 'acesso.manual', 'acesso-demo-dono', (SELECT id FROM apostilas ORDER BY id LIMIT 1), 'dono@resumix.com', 'Acesso Demo', 'aprovado', '{}'::jsonb, now()
ON CONFLICT (kiwify_order_id, evento) DO NOTHING;
