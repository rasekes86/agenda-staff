-- Pausa campeonato (mantiene registros)
revoke all on public.worki_monedas from public, anon, authenticated;
revoke all on public.worki_ranking from public, anon, authenticated;
create table if not exists public.worki_dudas (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 question text not null check (char_length(btrim(question)) between 3 and 500),
 status text not null default 'pendiente' check (status in ('pendiente','en_desarrollo','resuelta')), created_at timestamptz not null default now()
);
create unique index if not exists worki_dudas_unique on public.worki_dudas (user_id, lower(btrim(question)));
create index if not exists worki_dudas_status_date on public.worki_dudas(status,created_at desc);
alter table public.worki_dudas enable row level security;
revoke all on public.worki_dudas from public, anon, authenticated;
grant insert (id,question), select, update(status) on public.worki_dudas to authenticated;
create table if not exists public.worki_dudas_admins(user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.worki_dudas_admins enable row level security;
revoke all on public.worki_dudas_admins from public, anon, authenticated;
grant select(user_id) on public.worki_dudas_admins to authenticated;
drop policy if exists worki_dudas_admins_self on public.worki_dudas_admins;
create policy worki_dudas_admins_self on public.worki_dudas_admins for select to authenticated using(user_id=(select auth.uid()));
insert into public.worki_dudas_admins(user_id) select id from auth.users where lower(email) in ('cesar.fernandez@workout-events.com','mariana.chaves@workout-events.com','rasekes@gmail.com') on conflict do nothing;
drop policy if exists worki_dudas_insert on public.worki_dudas;
create policy worki_dudas_insert on public.worki_dudas for insert to authenticated with check ((select auth.uid())=user_id and status='pendiente');
drop policy if exists worki_dudas_read on public.worki_dudas;
create policy worki_dudas_read on public.worki_dudas for select to authenticated using(exists(select 1 from public.worki_dudas_admins where user_id=(select auth.uid())));
drop policy if exists worki_dudas_update on public.worki_dudas;
create policy worki_dudas_update on public.worki_dudas for update to authenticated using(exists(select 1 from public.worki_dudas_admins where user_id=(select auth.uid()))) with check(exists(select 1 from public.worki_dudas_admins where user_id=(select auth.uid())));
