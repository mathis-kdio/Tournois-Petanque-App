-- 0004 : durcissement du statut premium (RevenueCat).
--
-- La policy héritée du starter (« Users can update own profile. », WITH CHECK
-- NULL) laissait tout utilisateur authentifié écrire is_premium /
-- premium_expires_at / revenuecat_app_user_id de sa propre ligne.

-- 1. Les colonnes premium deviennent non écrivables par le client ; le
--    service_role garde ses privilèges.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS premium_event_at timestamptz;

REVOKE UPDATE, INSERT ON public.profiles FROM authenticated;
GRANT UPDATE (username, full_name, avatar_url, website)
  ON public.profiles TO authenticated;
GRANT INSERT (id, username, full_name, avatar_url, website)
  ON public.profiles TO authenticated;

REVOKE UPDATE, INSERT ON public.profiles FROM anon;

-- 2. Défense en profondeur : même si une policy ou un privilège était
--    réintroduit par erreur, un update portant un JWT ne touche pas au premium.
CREATE OR REPLACE FUNCTION public.protect_premium_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- auth.uid() est NULL pour service_role / postgres (webhook, migrations).
  IF auth.uid() IS NOT NULL THEN
    NEW.is_premium := OLD.is_premium;
    NEW.premium_expires_at := OLD.premium_expires_at;
    NEW.revenuecat_app_user_id := OLD.revenuecat_app_user_id;
    NEW.premium_event_at := OLD.premium_event_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_premium_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_premium_columns ON public.profiles;
CREATE TRIGGER protect_premium_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_premium_columns();

-- 3. RPC du webhook. p_is_premium NULL = ne pas modifier ; un événement plus
--    ancien que le dernier appliqué est ignoré (rejeu, livraison dans le
--    désordre).
CREATE OR REPLACE FUNCTION public.apply_revenuecat_event(
  p_app_user_id uuid,
  p_is_premium boolean DEFAULT NULL,
  p_set_expires boolean DEFAULT false,
  p_expires_at timestamptz DEFAULT NULL,
  p_event_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.profiles p
     SET is_premium = coalesce(p_is_premium, p.is_premium),
         premium_expires_at = CASE
           WHEN p_set_expires THEN p_expires_at
           ELSE p.premium_expires_at
         END,
         premium_event_at = coalesce(p_event_at, p.premium_event_at),
         revenuecat_app_user_id = p_app_user_id::text
   WHERE p.id = p_app_user_id
     AND (
       p_event_at IS NULL
       OR p.premium_event_at IS NULL
       OR p_event_at >= p.premium_event_at
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz)
  TO service_role;

-- 4. Lecture sûre : is_premium seul peut rester true entre l'expiration réelle
--    et l'event EXPIRATION.
CREATE OR REPLACE VIEW public.profiles_premium
WITH (security_invoker = true) AS
SELECT
  p.id,
  (
    p.is_premium
    AND (p.premium_expires_at IS NULL OR p.premium_expires_at > pg_catalog.now())
  ) AS is_premium_active,
  p.premium_expires_at
FROM public.profiles p;

GRANT SELECT ON public.profiles_premium TO authenticated;

-- 5. profiles_owner_select (0001) couvre déjà le propriétaire.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
