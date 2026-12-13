-- 002: próximo vencimento de cada conta fixa (valor e data da conta que chegou).
-- Rode uma vez no SQL Editor do Supabase, depois do schema.sql.
alter table bills add column if not exists due_on date;
alter table bills add column if not exists due_amount numeric(12,2) check (due_amount is null or due_amount > 0);
