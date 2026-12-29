-- =============================================================================
-- Gestion des exercices : type de charge, vérification des séries, fusion.
-- À exécuter dans le SQL Editor de Supabase, après 003. Rejouable sans risque.
-- =============================================================================

-- Convention de saisie de la charge :
--   barbell  = poids total, barre incluse   dumbbell = poids d'UN haltère
--   other    = poids affiché (machine, poulie, lest…)   null = pas encore précisé
alter table public.exercises add column if not exists load_type text
  check (load_type in ('barbell', 'dumbbell', 'other'));
alter table public.exercises add column if not exists bar_weight_kg numeric(5,2) not null default 20
  check (bar_weight_kg >= 0);

-- null = pas vérifiée, ok = valeur confirmée, excluded = gardée mais hors statistiques
alter table public.session_sets add column if not exists review_status text
  check (review_status in ('ok', 'excluded'));

-- Une série ressaisie n'a plus été vérifiée : son statut ne vaut plus
create or replace function public.reset_set_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.review_status is not distinct from old.review_status
     and (new.reps, new.weight_kg, new.duration_sec) is distinct from (old.reps, old.weight_kg, old.duration_sec)
  then
    new.review_status := null;
  end if;
  return new;
end $$;

drop trigger if exists session_sets_reset_review on public.session_sets;
create trigger session_sets_reset_review before update on public.session_sets
  for each row execute function public.reset_set_review();

create or replace view public.exercise_stats as
select
  ss.user_id,
  e.id        as exercise_id,
  e.name      as exercise_name,
  s.session_date,
  max(ss.weight_kg)                                        as max_weight,
  sum(ss.reps * ss.weight_kg)                              as volume,
  count(*)                                                 as total_sets,
  sum(ss.reps)                                             as total_reps
from public.session_sets ss
join public.session_exercises se on se.id = ss.session_exercise_id
join public.sessions s            on s.id  = se.session_id
join public.exercises e           on e.id  = se.exercise_id
where ss.reps is not null and ss.weight_kg is not null
  and ss.review_status is distinct from 'excluded'
group by ss.user_id, e.id, e.name, s.session_date;

-- "create or replace view" efface les options de la vue : à remettre à chaque fois
alter view public.exercise_stats set (security_invoker = on);

-- Déplace tout l'historique des exercices sources vers la cible, puis supprime les sources
create or replace function public.merge_exercises(target_id uuid, source_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if target_id = any(source_ids) then
    raise exception 'La cible ne peut pas être fusionnée avec elle-même';
  end if;
  perform 1 from public.exercises where id = target_id for update;
  if not found then
    raise exception 'Exercice cible introuvable';
  end if;

  update public.session_exercises set exercise_id = target_id where exercise_id = any(source_ids);
  update public.program_day_exercises set exercise_id = target_id where exercise_id = any(source_ids);

  -- Un jour de programme qui contenait les deux exercices ne garde que le premier
  delete from public.program_day_exercises d
  using public.program_day_exercises k
  where d.exercise_id = target_id and k.exercise_id = target_id
    and d.program_day_id = k.program_day_id
    and (k.sort_order, k.id) < (d.sort_order, d.id);

  delete from public.exercises where id = any(source_ids);
end $$;

-- Corrige des séries en une transaction : tout passe, ou rien.
-- changes = [{ id, reps, weight_kg, duration_sec, review_status }], valeurs complètes
create or replace function public.apply_set_corrections(changes jsonb, allowed_user_ids text[]) returns integer
language plpgsql set search_path = '' as $$
declare
  updated integer;
begin
  update public.session_sets ss
  set reps = c.reps, weight_kg = c.weight_kg, duration_sec = c.duration_sec, review_status = c.review_status
  from jsonb_to_recordset(changes)
    as c(id uuid, reps int, weight_kg numeric, duration_sec int, review_status text)
  where ss.id = c.id and ss.user_id = any(allowed_user_ids);
  get diagnostics updated = row_count;
  if updated <> jsonb_array_length(changes) then
    raise exception 'Certaines séries sont introuvables : aucune correction appliquée';
  end if;
  return updated;
end $$;

-- Comme pour les tables (003) : seul le serveur peut appeler ces fonctions
revoke execute on function public.merge_exercises(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.apply_set_corrections(jsonb, text[]) from public, anon, authenticated;
grant execute on function public.merge_exercises(uuid, uuid[]) to service_role;
grant execute on function public.apply_set_corrections(jsonb, text[]) to service_role;
