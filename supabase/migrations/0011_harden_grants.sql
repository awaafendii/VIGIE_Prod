-- ============================================================
-- VIGIE — migration 0011 : durcissement des privilèges (corrige 0009)
-- ------------------------------------------------------------
-- La migration 0009 a accordé « grant all on all tables » aux rôles anon /
-- authenticated. Effet de bord non voulu :
--   1) elle a RÉEXPOSÉ les colonnes de secret (credentials_sealed /
--      credentials_enc) en annulant le REVOKE colonne de la migration 0007 ;
--   2) elle a accordé l'ÉCRITURE (insert/update/delete) à anon/authenticated
--      sur toutes les tables de `app`, alors que TOUTES les écritures passent
--      par la clé service_role (qui contourne la RLS). Les rôles applicatifs
--      n'ont besoin que de SELECT (filtré par la RLS).
--
-- Cette migration rétablit le principe du moindre privilège sans rien casser :
-- les lectures RLS (asUser) ne font que des SELECT ; aucun chemin applicatif
-- n'écrit via anon/authenticated.
-- Idempotent : rejouable sans effet de bord.
-- ============================================================

-- 1) Retirer l'écriture aux rôles applicatifs (service_role conserve tout).
revoke insert, update, delete, truncate on all tables in schema app from anon, authenticated;

-- 2) Re-révoquer la lecture des colonnes de secret (restaure l'intention de 0007).
--    L'API ne les sélectionne jamais ; seule la clé service_role peut les lire.
do $$
begin
  begin revoke select (credentials_sealed) on app.integrations from authenticated; exception when others then null; end;
  begin revoke select (credentials_sealed) on app.integrations from anon;          exception when others then null; end;
  begin revoke select (credentials_enc)    on app.integrations from authenticated; exception when others then null; end;
  begin revoke select (credentials_enc)    on app.integrations from anon;          exception when others then null; end;
end $$;

-- 3) Objets créés ultérieurement : ne plus accorder l'écriture par défaut à
--    anon/authenticated (elles gardent SELECT, borné par la RLS de la table).
--    Rappel : toute nouvelle table de `app` DOIT activer la RLS.
alter default privileges in schema app revoke insert, update, delete on tables from anon, authenticated;

-- Recharger la configuration de PostgREST.
notify pgrst, 'reload schema';
