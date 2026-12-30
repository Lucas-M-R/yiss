-- =============================================================================
-- Matériel : poulie, machine et poids du corps s'ajoutent à barre et haltères.
-- À exécuter dans le SQL Editor de Supabase, après 006. Rejouable sans risque.
-- =============================================================================

--   barbell  = poids total, barre incluse      dumbbell   = poids d'UN haltère
--   cable    = poulie, poids affiché           machine    = poids affiché, ou disques des deux côtés
--   bodyweight = lest (0 = rien, négatif = aide d'un élastique)
--   other    = poids affiché                   null       = supposé d'après le nom
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.exercises'::regclass and conname = 'exercises_load_type_check'
      and pg_get_constraintdef(oid) like '%bodyweight%'
  ) then
    alter table public.exercises drop constraint if exists exercises_load_type_check;
    alter table public.exercises add constraint exercises_load_type_check
      check (load_type in ('barbell', 'dumbbell', 'cable', 'machine', 'bodyweight', 'other'));
    -- « Autre » mélangeait tout cela. Une seule fois, pour ne pas écraser un choix fait depuis
    update public.exercises set load_type = case
        when name ~* 'poulie|corde|c[âa]ble' then 'cable'
        when name ~* 'machine|smith|press|leg curl|leg extension' then 'machine'
        else 'bodyweight'
      end
    where load_type = 'other'
      and name ~* 'poulie|corde|c[âa]ble|machine|smith|press|leg curl|leg extension|traction|pull.?up|pompe|push.?up|\mdips?\M|suspendu|pistol';
  end if;
end $$;

-- L'aide d'un élastique (charge négative) ne retire rien au volume
create or replace view public.exercise_stats as
select
  ss.user_id,
  e.id        as exercise_id,
  e.name      as exercise_name,
  s.session_date,
  max(ss.weight_kg)                                        as max_weight,
  sum(ss.reps * greatest(ss.weight_kg, 0))                 as volume,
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
