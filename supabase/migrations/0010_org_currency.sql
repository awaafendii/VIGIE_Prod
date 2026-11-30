-- ============================================================
-- VIGIE — migration 0010 : devise de l'organisation
-- ------------------------------------------------------------
-- Les montants d'une PME sont dans SA devise (ex. GNF, XOF, EUR).
-- On la mémorise au niveau de l'organisation : détectée au 1er import
-- (ou choisie par l'utilisateur) côté serveur, puis relue à la connexion
-- pour réafficher les données persistées dans la bonne devise — côté PME
-- comme côté institution.
--
-- La table app.organizations est déjà exposée à l'API et grantée aux rôles
-- applicatifs (migration 0009) ; un GRANT au niveau table couvre les
-- colonnes ajoutées ensuite, donc aucun grant supplémentaire n'est requis.
-- ============================================================

alter table app.organizations add column if not exists currency text;
