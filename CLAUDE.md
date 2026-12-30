# CLAUDE.md — Contexte projet Spor

## Ce qu'est ce projet

**Spor** est une application mobile-first de suivi d'entraînement sportif en duo. Deux partenaires partagent leurs séances et peuvent voir mutuellement leur progression.

## Stack technique

| Couche | Technologie |
|--------|-------------|
| Framework | Nuxt 4 (`compatibilityVersion: 4`) |
| UI | Nuxt UI v4 (`@nuxt/ui@4.6.0`) + Tailwind CSS v4 |
| Auth | `nuxt-auth-utils@0.5.x` (sessions chiffrées via cookie) |
| Base de données | Supabase (PostgreSQL) via `@supabase/supabase-js` |
| PWA | `@vite-pwa/nuxt` |
| Déploiement cible | Vercel |

## Structure des fichiers clés

```
app/
  app.vue              # UApp > NuxtLayout > NuxtPage (ne pas oublier NuxtLayout !)
  assets/css/main.css  # @import "tailwindcss" + @import "@nuxt/ui" (OBLIGATOIRE en NuxtUI v4)
  layouts/
    auth.vue           # Page login : fond sombre centré
    default.vue        # App principale : header + bottom nav + slot
  pages/
    login.vue          # Formulaire email/password + magic link (toggle)
    auth/verify.vue    # Page de callback pour magic link
    index.vue          # Dashboard : séance du jour, semaine, stats rapides
    session/[date].vue # Séance : exercices + séries par utilisateur + partenaire
    exercises/index.vue   # Bibliothèque : créer, renommer, type de charge
    exercises/[id].vue    # Historique d'un exercice : corriger des séries, fusionner
    exercises/review.vue  # Vérification : anomalies, doublons, passe IA par copier-coller
    programs/          # Programmes d'entraînement (jours + exercices)
    stats/             # Graphiques de progression
    settings/          # Profil utilisateur
    import/            # Import de données
    invite/[token].vue # Invitation partenaire
  composables/
    useAuth.ts         # Wrapper useUserSession() + logout
  middleware/
    auth.ts            # Redirige vers /login si non connecté
server/
  middleware/
    auth.ts                      # Protège /api/* (sauf /api/auth/*)
  routes/
    auth/google.get.ts           # OAuth Google (problème Firefox)
  api/
    auth/
      login.post.ts              # Auth email/password via bcrypt (password_hash en base)
      send-magic-link.post.ts    # Envoie un lien de connexion par email (Resend)
      verify-magic-link.post.ts  # Vérifie le token du magic link
    users/             # GET/PATCH profil
    exercises/         # CRUD exercices
    programs/          # CRUD programmes + jours
    sessions/          # CRUD séances par date
    session-exercises/ # PATCH/DELETE exercices dans une séance
    sets.post.ts       # Création de séries
    sets/corrections.post.ts # Correction groupée de séries (tout ou rien)
    stats/             # Statistiques agrégées
    import.post.ts     # Import de données
    invitations/       # Invitation partenaire
  utils/
    supabase.ts        # Singleton client Supabase (service role), typé avec Database
shared/utils/
  exercise-review.ts   # Détection des valeurs suspectes et des doublons (fonctions pures)
  exercise-ai.ts       # Texte pour le chat IA et lecture stricte de sa réponse
shared/types/
  database.types.ts    # Types de la base (format `supabase gen types`) — à régénérer après tout changement de schéma
  auth.d.ts            # Forme de session.user (nuxt-auth-utils)
supabase/
  schema.sql           # Schéma complet à exécuter dans Supabase SQL Editor
```

## Variables d'environnement (.env)

```env
NUXT_SESSION_PASSWORD=    # 32+ caractères, chiffrement des sessions
NUXT_AUTH_EMAIL=          # Email de connexion (auth simple dev)
NUXT_AUTH_PASSWORD=       # Mot de passe de connexion (auth simple dev)
NUXT_PUBLIC_SUPABASE_URL= # URL du projet Supabase
NUXT_SUPABASE_SERVICE_KEY=# Clé service_role Supabase (pas la clé anon !)
NUXT_RESEND_API_KEY=      # Clé API Resend pour l'envoi d'emails (magic link)
NUXT_EMAIL_FROM=          # Optionnel : "Spor <noreply@votredomaine.com>"
NUXT_PUBLIC_APP_URL=      # URL de l'app (ex: http://localhost:3000 en dev)
NUXT_DEMO_MODE=           # Optionnel, local : "true" active la connexion démo (toujours active sur les previews Vercel)
# Google OAuth (optionnel, problème Firefox connu)
NUXT_OAUTH_GOOGLE_CLIENT_ID=
NUXT_OAUTH_GOOGLE_CLIENT_SECRET=
```

## État actuel (avril 2026)

### Ce qui fonctionne ✅

- **Auth complète** :
  - **Magic link par email** (Resend) — Le lien pointe vers `/auth/verify?token=...` (callback dédiée, `auth: false`)
  - **Email + mot de passe** (bcrypt) — L'utilisateur peut définir un mot de passe dans les paramètres
  - Google OAuth (problème sur Firefox, désactivé)
  - **Connexion démo** (previews Vercel uniquement, `VERCEL_ENV=preview`) — Bouton sur `/login` qui connecte le duo fictif `demo-user` / `demo-partner` et crée ses données (programme, 6 semaines d'historique, séance du jour) dans la base configurée. Jamais active en production. Voir `server/utils/demo.ts`
- **Storage des magic links** : Filesystem storage (`.data/magic-links/`) avec TTL de 15 minutes
- **Gestion des mots de passe** : Hachage bcrypt, API `/api/auth/set-password` pour définir/changer le mot de passe
- Styles Nuxt UI + Tailwind v4 correctement chargés
- Layout auth (login centré) + layout default (header + bottom nav)
- Connexion Supabase établie (credentials dans .env)
- Structure complète des pages et API
- Migration Supabase appliquée : colonne `password_hash` dans la table `users`
- Migration Supabase appliquée : `005_keep_review_status.sql` (une correction garde le statut validé)

### Ce qui reste à faire / bugs connus

1. **Page `/session/[date]`** — à tester une fois les données remplies
2. **Import de données** — page existe, à tester
3. **Auth Google : problème Firefox** — Google OAuth fonctionne sur Chromium mais pas sur Firefox. Désactivé pour l'instant.
4. **Domaine Resend** — En mode test, les emails ne sont envoyés qu'à l'adresse vérifiée dans Resend. Il faut vérifier un domaine pour envoyer à n'importe quelle adresse.
5. **Migration `003_enable_rls.sql` à appliquer** — Active RLS sur toutes les tables (alertes du Security Advisor Supabase). À exécuter dans le SQL Editor ; vérifier avant que `NUXT_SUPABASE_SERVICE_KEY` est bien la clé `service_role`, sinon l'app ne voit plus aucune donnée.
6. **Migration `004_exercise_review.sql` à appliquer** — Sans elle, `/exercises/review` et `/exercises/[id]` affichent un message d'erreur ; le reste de l'app fonctionne.
7. **Migration `006_superset.sql` à appliquer AVANT de déployer le code qui l'utilise** — Sans elle, reprendre une séance et `/exercises/review` échouent.
8. **Migration `007_equipment.sql` à appliquer, après 006** — Sans elle, enregistrer « Poulie », « Machine » ou « Poids du corps » échoue.

### Conventions de charge

- `exercises.load_type` = matériel (liste unique : `LOAD_TYPES` dans `exercise-review.ts`) : `barbell` = poids **total, barre incluse** (`bar_weight_kg`, 20 par défaut ; 0 = poids inconnu, on note seulement les disques des deux côtés) ; `dumbbell` = poids d'**un** haltère ; `cable` (poulie), `machine`, `other` = poids affiché ; `bodyweight` = lest ; `null` = supposé d'après le nom
- `session_sets.review_status` : `ok` = valeur confirmée ; `excluded` = gardée mais hors de `exercise_stats`. Remis à `null` par un trigger quand la série est ressaisie
- `session_exercises.is_superset` : exercice fait en superset ce jour-là (pastille en séance, filtre dans les stats). Porté par la séance, pas par l'intitulé : ne pas créer d'exercice « Superset … »
- `bodyweight` (tractions, pompes, dips) : 0 kg ou vide = poids du corps, charge négative = aide d'un élastique ; jamais signalés comme anomalies
- PostgREST plafonne chaque réponse à 1000 lignes sans erreur : passer par `fetchAll` (`server/utils/duo.ts`) pour lire un historique
- `create or replace view exercise_stats` efface `security_invoker` : le remettre à chaque fois

### Configuration Magic Link (Resend)

Pour activer l'authentification par magic link :

1. Créer un compte sur [resend.com](https://resend.com)
2. Récupérer la clé API
3. Ajouter dans `.env` :

   ```env
   NUXT_RESEND_API_KEY=re_xxxxx
   NUXT_PUBLIC_APP_URL=http://localhost:3000  # ou URL prod
   ```

4. (Optionnel) Configurer un domaine vérifié dans Resend et modifier `NUXT_EMAIL_FROM`

Le magic link expire après 15 minutes.

## Modèle de données (résumé)

```
users ←──────────────── partner_id (auto-référence)
  ↓ created_by
programs → program_days → program_day_exercises → exercises
  ↓
sessions (unique par date + user)
  ↓ session_participants (les 2 partenaires)
  ↓
session_exercises → session_sets (une ligne par série × user)
                    ↑
                  exercises
```

Vue SQL : `exercise_stats` — charge max + volume par exercice + utilisateur + date

## Commandes utiles

```bash
yarn dev          # Démarrage serveur de dev
yarn build        # Build production
yarn preview      # Preview build prod
yarn typecheck    # Vérification TypeScript (doit rester à 0 erreur)
SUPABASE_PROJECT_ID=xxx npx supabase login && yarn db:types  # Régénère shared/types/database.types.ts
```

## Points d'attention NuxtUI v4

- **Toujours** avoir `app/assets/css/main.css` avec `@import "tailwindcss"` et `@import "@nuxt/ui"`
- **Toujours** avoir `<NuxtLayout>` dans `app/app.vue` sinon les layouts ne s'appliquent pas
- `app/app.config.ts` (dans `app/`, sinon ignoré en Nuxt 4) : `ui: { colors: { primary: 'violet', neutral: 'zinc' } }`
- Props `color` : uniquement les alias sémantiques (`primary`, `neutral`, `success`, `warning`, `error`, `info`), jamais `violet`/`red`/`zinc`…
- `colorMode: { preference: 'dark', fallback: 'dark' }` dans `nuxt.config.ts`
