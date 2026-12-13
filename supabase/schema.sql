-- Finanças do casal — esquema do banco (Supabase → SQL Editor → cole tudo → Run).
-- Pode rodar de novo sem perder dados (usa "if not exists" / "or replace").
--
-- Ideia: uma "casa" (household) com dois membros. Cada um entra com o próprio
-- e-mail e senha; o primeiro cria a casa e recebe um código de convite, o
-- segundo entra com esse código. A RLS garante que só os membros da casa leem
-- ou mudam os dados dela.

create extension if not exists pgcrypto;

-- ── Tabelas ──────────────────────────────────────────────────────────────
create table if not exists households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'Nossa casa',
  invite_code text not null unique default upper(substr(md5(random()::text), 1, 6)),
  pct_need    numeric(5,2) not null default 50,   -- necessidades
  pct_want    numeric(5,2) not null default 30,   -- desejos
  pct_save    numeric(5,2) not null default 20,   -- poupança
  usual_pay   numeric(12,2) check (usual_pay is null or usual_pay > 0),  -- salário normal da semana (previsão)
  created_at  timestamptz not null default now()
);

create table if not exists members (
  household_id uuid not null references households(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null,
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)                       -- cada pessoa pertence a uma casa só
);

create table if not exists categories (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  emoji        text not null default '',
  grp          text not null check (grp in ('need','want','save')),
  share        numeric(5,2) not null default 0,  -- % do seu grupo (necessidades/desejos/poupança)
  sort         int not null default 0,
  archived     boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists categories_household on categories(household_id);

-- Renda: cada pagamento recebido (ex.: o salário de toda semana).
create table if not exists incomes (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  person       uuid not null references auth.users(id) on delete cascade,
  received_on  date not null default current_date,
  amount       numeric(12,2) not null check (amount > 0),
  note         text not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists incomes_household_date on incomes(household_id, received_on);

-- Contas fixas: o app separa de cada pagamento semanal a parte delas
-- (semanal = inteira, mensal × 12/52, a cada 2 meses × 6/52).
create table if not exists bills (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  emoji        text not null default '',
  amount       numeric(12,2) not null check (amount > 0),
  every        text not null check (every in ('week','month','2months','year')),
  category_id  uuid references categories(id) on delete set null,  -- gastos dessa categoria saem da reserva
  active       boolean not null default true,
  sort         int not null default 0,
  due_on       date,                                   -- próximo vencimento (conta que já chegou)
  due_amount   numeric(12,2) check (due_amount is null or due_amount > 0),
  due_repeat   boolean not null default false,              -- depois de paga, vence de novo no próximo período
  created_at   timestamptz not null default now()
);
create index if not exists bills_household on bills(household_id);

create table if not exists expenses (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  amount       numeric(12,2) not null check (amount > 0),
  category_id  uuid references categories(id) on delete set null,
  spent_by     uuid references auth.users(id) on delete set null,  -- null = os dois / conjunto
  spent_on     date not null default current_date,
  note         text not null default '',
  created_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists expenses_household_date on expenses(household_id, spent_on);

-- ── Quem é membro ────────────────────────────────────────────────────────
create or replace function my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from members where user_id = auth.uid()
$$;

create or replace function is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where household_id = h and user_id = auth.uid())
$$;

-- ── Criar casa / entrar com código ───────────────────────────────────────
create or replace function create_household(my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    raise exception 'Você já faz parte de uma casa';
  end if;
  insert into households default values returning id into h;
  insert into members (household_id, user_id, name) values (h, auth.uid(), trim(my_name));
  -- Categorias iniciais (dá para editar no app). share = % dentro do grupo.
  insert into categories (household_id, name, emoji, grp, share, sort) values
    (h, 'Aluguel',              '🏠', 'need', 50, 1),
    (h, 'Mercado',              '🛒', 'need', 22, 2),
    (h, 'Contas (luz, gás, net, celular)', '💡', 'need', 14, 3),
    (h, 'Transporte',           '🚌', 'need', 9,  4),
    (h, 'Saúde',                '💊', 'need', 5,  5),
    (h, 'Restaurantes e delivery', '🍕', 'want', 30, 6),
    (h, 'Lazer',                '🎬', 'want', 20, 7),
    (h, 'Compras',              '🛍️', 'want', 25, 8),
    (h, 'Assinaturas',          '📺', 'want', 10, 9),
    (h, 'Viagens',              '✈️', 'want', 15, 10),
    (h, 'Reserva de emergência', '🛟', 'save', 50, 11),
    (h, 'Investimentos',        '📈', 'save', 30, 12),
    (h, 'Envio ao Brasil',      '🇧🇷', 'save', 20, 13);
  return h;
end $$;

create or replace function join_household(code text, my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    raise exception 'Você já faz parte de uma casa';
  end if;
  select id into h from households where invite_code = upper(trim(code));
  if h is null then raise exception 'Código não encontrado'; end if;
  if (select count(*) from members where household_id = h) >= 2 then
    raise exception 'Esta casa já tem duas pessoas';
  end if;
  insert into members (household_id, user_id, name) values (h, auth.uid(), trim(my_name));
  return h;
end $$;

grant execute on function create_household(text), join_household(text, text),
  my_household(), is_member(uuid) to authenticated;

-- ── Segurança (RLS): só os membros da casa ───────────────────────────────
alter table households enable row level security;
alter table members    enable row level security;
alter table categories enable row level security;
alter table incomes    enable row level security;
alter table expenses   enable row level security;
alter table bills      enable row level security;

drop policy if exists "household read"   on households;
drop policy if exists "household update" on households;
create policy "household read"   on households for select using (is_member(id));
create policy "household update" on households for update using (is_member(id)) with check (is_member(id));

drop policy if exists "members read"       on members;
drop policy if exists "members rename self" on members;
create policy "members read" on members for select using (is_member(household_id));
create policy "members rename self" on members for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['categories','incomes','expenses','bills'] loop
    execute format('drop policy if exists "member all" on %I', t);
    execute format('create policy "member all" on %I for all using (is_member(household_id)) with check (is_member(household_id))', t);
  end loop;
end $$;

-- Quem gastou / de quem é a renda tem de ser alguém da casa.
create or replace function check_person() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  -- Em comandos separados: cada tabela só tem uma das duas colunas.
  if tg_table_name = 'incomes' then p := new.person; else p := new.spent_by; end if;
  if p is not null and not exists (select 1 from members where household_id = new.household_id and user_id = p) then
    raise exception 'Pessoa não pertence a esta casa';
  end if;
  return new;
end $$;

drop trigger if exists incomes_person on incomes;
create trigger incomes_person before insert or update on incomes
  for each row execute function check_person();
drop trigger if exists expenses_person on expenses;
create trigger expenses_person before insert or update on expenses
  for each row execute function check_person();

-- ── Tempo real (os dois celulares se atualizam sozinhos) ─────────────────
do $$
declare t text;
begin
  foreach t in array array['households','members','categories','incomes','expenses','bills'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
