-- Notas Staff: notas compartidas en el inicio de Agenda Staff (para Guardia).
-- Cualquier cuenta con sesión puede leer, escribir, tachar y borrar.
-- Las notas se borran solas a los 7 días, salvo las que empiezan por "IMPORTANTE:".
create table if not exists public.notas_staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  autor text not null default coalesce(auth.jwt()->>'email','') check (char_length(autor) <= 120),
  texto text not null check (char_length(btrim(texto)) between 1 and 500),
  importante boolean generated always as (upper(btrim(texto)) like 'IMPORTANTE:%') stored,
  hecho boolean not null default false,
  hecho_por text,
  created_at timestamptz not null default now()
);
create index if not exists notas_staff_created on public.notas_staff(created_at desc);
alter table public.notas_staff enable row level security;
revoke all on public.notas_staff from public, anon, authenticated;
grant select, insert (id, texto, autor), update (hecho, hecho_por), delete on public.notas_staff to authenticated;

drop policy if exists notas_staff_read on public.notas_staff;
create policy notas_staff_read on public.notas_staff for select to authenticated using (true);
drop policy if exists notas_staff_insert on public.notas_staff;
create policy notas_staff_insert on public.notas_staff for insert to authenticated with check ((select auth.uid()) = user_id and hecho = false);
drop policy if exists notas_staff_update on public.notas_staff;
create policy notas_staff_update on public.notas_staff for update to authenticated using (true) with check (true);
drop policy if exists notas_staff_delete on public.notas_staff;
create policy notas_staff_delete on public.notas_staff for delete to authenticated using (true);

-- Limpieza automática (opcional, si el proyecto tiene la extensión pg_cron activada).
-- La extensión también oculta y borra las notas caducadas al cargar, así que esto es solo un refuerzo.
-- select cron.schedule('notas_staff_limpieza', '0 4 * * *',
--   $$delete from public.notas_staff where not importante and created_at < now() - interval '7 days'$$);
