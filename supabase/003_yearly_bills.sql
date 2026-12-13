-- 003: contas pagas uma vez por ano (ex.: TV licence).
alter table bills drop constraint if exists bills_every_check;
alter table bills add constraint bills_every_check check (every in ('week','month','2months','year'));
