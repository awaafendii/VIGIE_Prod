-- ============================================================
-- VIGIE — 0009 : droits d'accès API + exposition du schéma `app`
-- ------------------------------------------------------------
-- Les migrations 0001→0008 créent tout dans le schéma `app`, mais PostgREST
-- (l'API Supabase) n'autorise que les schémas EXPOSÉS et les rôles de l'API
-- n'ont aucun droit par défaut sur un schéma personnalisé. Sans ce fichier,
-- toute requête `/rest/v1` vers `app.*` échoue (PGRST106 ou « permission denied »),
-- donc `/api/auth/session` ne renvoie aucune organisation et l'application ne
-- sait pas qu'un compte est PME ou institution.
--
-- La RLS (migrations 0002, 0004, 0006, 0008) reste la barrière de sécurité :
-- accorder les droits de table aux rôles anon/authenticated est le modèle
-- Supabase standard (les lignes visibles sont filtrées par les policies).
-- `service_role` contourne la RLS (opérations système côté serveur).
-- Idempotent : rejouable sans effet de bord.
-- ============================================================

-- 1) Accès au schéma et à ses objets pour les rôles de l'API
grant usage on schema app to anon, authenticated, service_role;

grant all on all tables    in schema app to anon, authenticated, service_role;
grant all on all sequences in schema app to anon, authenticated, service_role;
grant all on all routines  in schema app to anon, authenticated, service_role;

-- Objets créés ultérieurement : mêmes droits automatiquement
alter default privileges in schema app grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema app grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema app grant all on routines  to anon, authenticated, service_role;

-- 2) Exposer le schéma `app` à l'API (équivalent du réglage « Exposed schemas »
--    du dashboard, stocké sur le rôle `authenticator`).
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, app';

-- Recharger la configuration de PostgREST sans attendre
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
