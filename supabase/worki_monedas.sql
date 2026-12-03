-- Monedas W y campeonato de Workí.
-- Cada vez que alguien genera documentos con una plantilla se guarda una fila:
-- quién, cuántas monedas (1 por PDF bien generado; 1 por documento colectivo rellenado)
-- y el resumen numérico de la generación. No se guardan nombres, DNI ni los PDF.
-- Ejecutar una vez en el editor SQL de Supabase.

create table if not exists public.worki_monedas (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_name text not null default 'Usuario',
  coins integer not null check (coins between 0 and 5000),
  mode text not null check (mode in ('individual', 'colectivo')),
  template_name text,
  people integer not null default 0 check (people >= 0),
  missing integer not null default 0 check (missing >= 0),
  failed integer not null default 0 check (failed >= 0),
  created_at timestamptz not null default now()
);

create index if not exists worki_monedas_user_created_idx
  on public.worki_monedas (user_id, created_at desc);

alter table public.worki_monedas enable row level security;

-- Todo el equipo con sesión puede ver el campeonato.
drop policy if exists "Authenticated users can view Worki coins" on public.worki_monedas;
create policy "Authenticated users can view Worki coins"
  on public.worki_monedas for select
  to authenticated
  using (true);

-- Cada persona solo puede sumar monedas a su nombre. Nadie puede editarlas ni borrarlas desde la extensión.
drop policy if exists "Users can add their own Worki coins" on public.worki_monedas;
create policy "Users can add their own Worki coins"
  on public.worki_monedas for insert
  to authenticated
  with check (auth.uid() = user_id);

grant select, insert on public.worki_monedas to authenticated;
revoke all on public.worki_monedas from anon;

-- Ranking por persona (hora de Madrid para semana y mes).
create or replace view public.worki_ranking
  with (security_invoker = true) as
select
  user_id,
  (array_agg(user_name order by created_at desc))[1] as user_name,
  sum(coins)::int as total,
  coalesce(sum(coins) filter (
    where created_at >= (date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid')
  ), 0)::int as mes,
  coalesce(sum(coins) filter (
    where created_at >= (date_trunc('week', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid')
  ), 0)::int as semana,
  count(*)::int as generaciones,
  sum(people)::int as personas,
  sum(missing)::int as sin_firma,
  sum(failed)::int as errores,
  max(created_at) as ultima
from public.worki_monedas
group by user_id;

grant select on public.worki_ranking to authenticated;
revoke all on public.worki_ranking from anon;
