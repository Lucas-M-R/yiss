-- =============================================================================
-- Corriger une série déjà validée la laisse validée.
-- À exécuter dans le SQL Editor de Supabase, après 004. Rejouable sans risque.
-- =============================================================================

-- Une série ressaisie en séance n'a plus été vérifiée : son statut ne vaut plus.
-- Une correction (apply_set_corrections) choisit elle-même le statut : il est gardé.
create or replace function public.reset_set_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('spor.keep_review_status', true) is distinct from 'on'
     and new.review_status is not distinct from old.review_status
     and (new.reps, new.weight_kg, new.duration_sec) is distinct from (old.reps, old.weight_kg, old.duration_sec)
  then
    new.review_status := null;
  end if;
  return new;
end $$;

create or replace function public.apply_set_corrections(changes jsonb, allowed_user_ids text[]) returns integer
language plpgsql set search_path = '' as $$
declare
  updated integer;
begin
  perform set_config('spor.keep_review_status', 'on', true);
  update public.session_sets ss
  set reps = c.reps, weight_kg = c.weight_kg, duration_sec = c.duration_sec, review_status = c.review_status
  from jsonb_to_recordset(changes)
    as c(id uuid, reps int, weight_kg numeric, duration_sec int, review_status text)
  where ss.id = c.id and ss.user_id = any(allowed_user_ids);
  get diagnostics updated = row_count;
  perform set_config('spor.keep_review_status', '', true);
  if updated <> jsonb_array_length(changes) then
    raise exception 'Certaines séries sont introuvables : aucune correction appliquée';
  end if;
  return updated;
end $$;
