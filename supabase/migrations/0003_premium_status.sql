-- 0003 : miroir du statut premium (RevenueCat) dans public.profiles.
-- Source de vérité : RevenueCat. Ces colonnes sont écrites par le webhook
-- (service_role uniquement), voir 0004 pour le durcissement des droits.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_premium boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS premium_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revenuecat_app_user_id text;

CREATE INDEX IF NOT EXISTS profiles_is_premium_idx
  ON public.profiles (is_premium)
  WHERE is_premium;
