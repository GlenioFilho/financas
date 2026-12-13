-- 006: vencimento que se repete (ex.: aluguel todo dia 15). Depois do ✓ Paguei,
-- o app passa a data para o próximo período em vez de apagar.
alter table bills add column if not exists due_repeat boolean not null default false;
