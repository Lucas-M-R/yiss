-- =============================================================================
-- Superset : une pastille sur l'exercice d'une séance, reprise dans les stats.
-- À exécuter dans le SQL Editor de Supabase, après 005. Rejouable sans risque.
-- =============================================================================

-- Porté par la séance et non par l'exercice : l'historique reste entier.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'session_exercises' and column_name = 'is_superset'
  ) then
    alter table public.session_exercises add column is_superset boolean not null default false;
    -- Jusqu'ici l'info était dans l'intitulé. Une seule fois, pour ne pas écraser un choix fait depuis
    update public.session_exercises se set is_superset = true
    from public.exercises e
    where e.id = se.exercise_id and e.name ilike 'superset%';
  end if;
end $$;

create or replace view public.exercise_stats as
select
  ss.user_id,
  e.id        as exercise_id,
  e.name      as exercise_name,
  s.session_date,
  max(ss.weight_kg)                                        as max_weight,
  sum(ss.reps * ss.weight_kg)                              as volume,
  count(*)                                                 as total_sets,
  sum(ss.reps)                                             as total_reps,
  bool_or(se.is_superset)                                  as is_superset
from public.session_sets ss
join public.session_exercises se on se.id = ss.session_exercise_id
join public.sessions s            on s.id  = se.session_id
join public.exercises e           on e.id  = se.exercise_id
where ss.reps is not null and ss.weight_kg is not null
  and ss.review_status is distinct from 'excluded'
group by ss.user_id, e.id, e.name, s.session_date;

-- "create or replace view" efface les options de la vue : à remettre à chaque fois
alter view public.exercise_stats set (security_invoker = on);
