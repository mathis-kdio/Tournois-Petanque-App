-- 0003 : miroir du statut premium (RevenueCat) dans public.profiles.
-- Source de vérité : RevenueCat. Ces colonnes sont écrites par le webhook
-- (service_role uniquement), voir 0004 pour le durcissement des droits.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_premium boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS premium_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revenuecat_app_user_id text;

-- Pas d'index sur is_premium : même motif que les 9 index morts supprimés en
-- 0002 (advisor unused_index). Les deux seules requêtes qui lisent la colonne —
-- public.is_premium() et public.apply_revenuecat_event() — filtrent sur p.id
-- (auth.uid() / app_user_id), couvert par la clé primaire ; un index partiel
-- sur is_premium ne serait lu par aucun plan.
