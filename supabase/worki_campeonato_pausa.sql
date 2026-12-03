-- Pausa temporal del campeonato Workí. Conserva todas las filas y políticas.
-- No reactivar hasta contar con validación fiable de las generaciones.
revoke all on public.worki_monedas from public, anon, authenticated;
revoke all on public.worki_ranking from public, anon, authenticated;
