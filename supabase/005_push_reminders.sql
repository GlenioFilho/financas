-- 005: avisos no celular das contas a vencer (Edge Function "lembretes").
-- Rode depois de 004. Pode rodar de novo sem problema.

-- Celulares que pediram avisos (cada pessoa vê e apaga só os seus).
create table if not exists push_subscriptions (
  endpoint     text primary key,
  household_id uuid not null references households(id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh       text not null,
  auth         text not null,
  created_at   timestamptz not null default now()
);
alter table push_subscriptions enable row level security;
drop policy if exists "own subscriptions" on push_subscriptions;
create policy "own subscriptions" on push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(household_id));

-- Só o servidor lê estas duas (RLS ligado e nenhuma regra = ninguém do app).
create table if not exists push_config (id int primary key check (id = 1), public_key text not null, private_key text not null);
alter table push_config enable row level security;
create table if not exists push_log (key text primary key, sent_at timestamptz not null default now());
alter table push_log enable row level security;

-- De hora em hora, das 7h às 12h UTC: a função só manda depois das 9h de Dublin, uma vez por aviso.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('financas-lembretes') where exists (select 1 from cron.job where jobname = 'financas-lembretes');
select cron.schedule('financas-lembretes', '0 7-12 * * *', $$
  select net.http_post(
    url := 'https://lwgdtuhqxxecmvkchjup.supabase.co/functions/v1/lembretes',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb);
  delete from public.push_log where sent_at < now() - interval '90 days';
$$);
