-- =============================================================================
-- SPOR — Schéma Supabase
-- À exécuter dans l'éditeur SQL de votre projet Supabase
-- =============================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- =============================================================================
-- USERS
-- =============================================================================
create table users (
  id             text primary key,           -- OAuth sub (Google user ID)
  email          text unique not null,
  display_name   text not null,
  avatar_url     text,
  partner_id     text references users(id) on delete set null,
  created_at     timestamptz default now()
);

-- =============================================================================
-- PARTNER INVITATIONS
-- =============================================================================
create table partner_invitations (
  id           uuid primary key default gen_random_uuid(),
  inviter_id   text not null references users(id) on delete cascade,
  invitee_email text not null,
  token        text unique not null default encode(gen_random_bytes(32), 'hex'),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'expired')),
  expires_at   timestamptz not null default (now() + interval '7 days'),
  created_at   timestamptz default now()
);

-- =============================================================================
-- EXERCISES
-- =============================================================================
create table exercises (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  category     text not null default 'strength' check (category in ('strength', 'cardio')),
  created_by   text references users(id) on delete set null,  -- null = exercice global
  created_at   timestamptz default now(),
  unique(name, created_by)
);

-- Exercices globaux de départ (mockup)
insert into exercises (name, category, created_by) values
  ('Développé couché', 'strength', null),
  ('Squat', 'strength', null),
  ('Soulevé de terre', 'strength', null),
  ('Développé militaire', 'strength', null),
  ('Tirage vertical', 'strength', null),
  ('Rowing barre', 'strength', null),
  ('Curl biceps', 'strength', null),
  ('Extension triceps', 'strength', null),
  ('Leg press', 'strength', null),
  ('Fentes', 'strength', null),
  ('Tapis de course', 'cardio', null),
  ('Vélo elliptique', 'cardio', null),
  ('Escalier', 'cardio', null),
  ('Rameur', 'cardio', null);

-- =============================================================================
-- PROGRAMS
-- =============================================================================
create table programs (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  owner_id     text not null references users(id) on delete cascade,
  is_shared    boolean not null default false,  -- true = partagé avec le partenaire
  created_at   timestamptz default now()
);

-- =============================================================================
-- PROGRAM DAYS
-- =============================================================================
create table program_days (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references programs(id) on delete cascade,
  label        text not null,   -- ex: "Lundi", "Jour A", "Poussée"
  sort_order   int not null default 0,
  created_at   timestamptz default now()
);

-- =============================================================================
-- PROGRAM DAY EXERCISES
-- =============================================================================
create table program_day_exercises (
  id              uuid primary key default gen_random_uuid(),
  program_day_id  uuid not null references program_days(id) on delete cascade,
  exercise_id     uuid not null references exercises(id) on delete cascade,
  default_sets    int not null default 3,
  sort_order      int not null default 0
);

-- =============================================================================
-- SESSIONS
-- =============================================================================
create table sessions (
  id               uuid primary key default gen_random_uuid(),
  session_date     date not null,
  program_day_id   uuid references program_days(id) on delete set null,
  created_by       text not null references users(id) on delete cascade,
  notes            text,
  created_at       timestamptz default now(),
  unique(session_date, created_by)
);

-- =============================================================================
-- SESSION PARTICIPANTS
-- Les deux partenaires sont liés à la même session
-- =============================================================================
create table session_participants (
  session_id  uuid not null references sessions(id) on delete cascade,
  user_id     text not null references users(id) on delete cascade,
  primary key (session_id, user_id)
);

-- =============================================================================
-- SESSION EXERCISES
-- Exercices d'une séance (peut dévier du programme)
-- =============================================================================
create table session_exercises (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references sessions(id) on delete cascade,
  exercise_id  uuid not null references exercises(id) on delete cascade,
  sets_count   int not null default 3,
  sort_order   int not null default 0,
  notes        text,
  is_superset  boolean not null default false
);

-- =============================================================================
-- SESSION SETS
-- Une ligne par série × par personne
-- =============================================================================
create table session_sets (
  id                   uuid primary key default gen_random_uuid(),
  session_exercise_id  uuid not null references session_exercises(id) on delete cascade,
  user_id              text not null references users(id) on delete cascade,
  set_number           int not null,
  reps                 int,           -- null pour cardio
  weight_kg            numeric(6,2),  -- null pour cardio ou poids de corps
  duration_sec         int,           -- cardio ou repos optionnel
  rest_sec             int,           -- temps de repos après la série (optionnel)
  created_at           timestamptz default now(),
  unique(session_exercise_id, user_id, set_number)
);

-- =============================================================================
-- INDEX
-- =============================================================================
create index idx_sessions_date          on sessions(session_date);
create index idx_sessions_created_by    on sessions(created_by);
create index idx_session_exercises_sid  on session_exercises(session_id);
create index idx_session_sets_sie       on session_sets(session_exercise_id);
create index idx_session_sets_user      on session_sets(user_id);
create index idx_exercises_category     on exercises(category);

-- =============================================================================
-- VIEW: stats par exercice et par utilisateur
-- Agrège charge max et volume total
-- =============================================================================
create or replace view exercise_stats as
select
  ss.user_id,
  e.id        as exercise_id,
  e.name      as exercise_name,
  s.session_date,
  max(ss.weight_kg)                                        as max_weight,
  sum(ss.reps * ss.weight_kg)                              as volume,
  count(*)                                                 as total_sets,
  sum(ss.reps)                                             as total_reps
from session_sets ss
join session_exercises se on se.id = ss.session_exercise_id
join sessions s            on s.id  = se.session_id
join exercises e           on e.id  = se.exercise_id
where ss.reps is not null and ss.weight_kg is not null
group by ss.user_id, e.id, e.name, s.session_date;

alter view exercise_stats set (security_invoker = on);

-- =============================================================================
-- SÉCURITÉ : RLS activé sans policy → seul le serveur (clé service_role) accède
-- aux données ; l'API REST avec les clés anon / authenticated ne voit rien.
-- =============================================================================
alter table users                  enable row level security;
alter table partner_invitations    enable row level security;
alter table exercises              enable row level security;
alter table programs               enable row level security;
alter table program_days           enable row level security;
alter table program_day_exercises  enable row level security;
alter table sessions               enable row level security;
alter table session_participants   enable row level security;
alter table session_exercises      enable row level security;
alter table session_sets           enable row level security;

revoke all on all tables in schema public from anon, authenticated;
-- …et sur les tables créées plus tard, au cas où une migration oublierait RLS
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- =============================================================================
-- GESTION DES EXERCICES (= migrations 004 à 007)
-- =============================================================================
-- Convention de saisie de la charge :
--   barbell  = poids total, barre incluse   dumbbell = poids d'UN haltère
--   cable, machine, other = poids affiché            null = supposé d'après le nom
--   bodyweight = lest (0 = rien, négatif = aide d'un élastique)
alter table public.exercises add column if not exists load_type text
  check (load_type in ('barbell', 'dumbbell', 'cable', 'machine', 'bodyweight', 'other'));
alter table public.exercises add column if not exists bar_weight_kg numeric(5,2) not null default 20
  check (bar_weight_kg >= 0);

-- null = pas vérifiée, ok = valeur confirmée, excluded = gardée mais hors statistiques
alter table public.session_sets add column if not exists review_status text
  check (review_status in ('ok', 'excluded'));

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

-- Comme pour les tables (003) : seul le serveur peut appeler ces fonctions
revoke execute on function public.merge_exercises(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.apply_set_corrections(jsonb, text[]) from public, anon, authenticated;
grant execute on function public.merge_exercises(uuid, uuid[]) to service_role;
grant execute on function public.apply_set_corrections(jsonb, text[]) to service_role;
