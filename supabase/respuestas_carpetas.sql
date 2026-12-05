-- Carpetas de respuestas (Respuestas sugeridas de Agenda Staff).
-- Cada persona crea sus carpetas con las respuestas que quiera. Puede compartir una carpeta
-- con compañeros concretos (por su correo) o con todo el equipo. Solo quien la crea puede
-- cambiarla o borrarla; con quien se comparte solo puede verla y usar sus respuestas.
create table if not exists public.respuestas_carpetas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  autor text not null default coalesce(auth.jwt()->>'email', '') check (char_length(autor) <= 120),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  -- [{ "id": "...", "titulo": "...", "texto": "...", "para": "todos|companero|trabajador|candidato" }]
  respuestas jsonb not null default '[]'::jsonb check (jsonb_typeof(respuestas) = 'array' and jsonb_array_length(respuestas) <= 300),
  compartida_con text[] not null default '{}' check (coalesce(array_length(compartida_con, 1), 0) <= 100),
  todo_equipo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists respuestas_carpetas_user on public.respuestas_carpetas(user_id);
create index if not exists respuestas_carpetas_compartida on public.respuestas_carpetas using gin (compartida_con);

alter table public.respuestas_carpetas enable row level security;
revoke all on public.respuestas_carpetas from public, anon, authenticated;
grant select, insert (id, nombre, respuestas, compartida_con, todo_equipo, updated_at),
  update (nombre, respuestas, compartida_con, todo_equipo, updated_at), delete
  on public.respuestas_carpetas to authenticated;

-- Ver: las tuyas, las compartidas contigo por correo y las compartidas con todo el equipo.
drop policy if exists respuestas_carpetas_read on public.respuestas_carpetas;
create policy respuestas_carpetas_read on public.respuestas_carpetas for select to authenticated
  using (
    user_id = (select auth.uid())
    or todo_equipo
    or lower(coalesce((select auth.jwt()->>'email'), '')) = any (compartida_con)
  );
-- Crear, cambiar y borrar: solo las tuyas.
drop policy if exists respuestas_carpetas_insert on public.respuestas_carpetas;
create policy respuestas_carpetas_insert on public.respuestas_carpetas for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists respuestas_carpetas_update on public.respuestas_carpetas;
create policy respuestas_carpetas_update on public.respuestas_carpetas for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists respuestas_carpetas_delete on public.respuestas_carpetas;
create policy respuestas_carpetas_delete on public.respuestas_carpetas for delete to authenticated
  using (user_id = (select auth.uid()));
