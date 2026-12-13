-- 004: salário normal da semana (usado para prever os próximos pagamentos).
alter table households add column if not exists usual_pay numeric(12,2) check (usual_pay is null or usual_pay > 0);
