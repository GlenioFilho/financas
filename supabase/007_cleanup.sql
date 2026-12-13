-- 007: manter o banco pequeno. Rode depois de 006. Pode rodar de novo sem problema.
-- O que mais cresce sozinho é o histórico do pg_cron (uma linha a cada execução dos avisos).
-- Toda noite (3h30 UTC) apaga esse histórico com mais de 7 dias.
-- Os dados de vocês (entradas, gastos, contas) nunca são apagados.
-- O push_log já se limpa no próprio job dos avisos (90 dias).
select cron.unschedule('financas-limpeza') where exists (select 1 from cron.job where jobname = 'financas-limpeza');
select cron.schedule('financas-limpeza', '30 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$);
delete from cron.job_run_details where end_time < now() - interval '7 days';
