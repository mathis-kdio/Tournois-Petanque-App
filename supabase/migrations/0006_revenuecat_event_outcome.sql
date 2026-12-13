-- 0006 : la RPC du webhook distingue « appliqué », « périmé » et « profil
--         inexistant ».
--
-- 0004 renvoyait un boolean : le webhook répondait 200 aussi bien pour un
-- événement périmé (voulu) que pour un profil absent (perte silencieuse d'un
-- octroi, que RevenueCat ne rejoue pas avant le prochain RENEWAL).

-- Le type de retour change : `CREATE OR REPLACE` ne suffit pas, il faut DROP
-- (ce qui supprime aussi les GRANT, redonnés plus bas).
DROP FUNCTION IF EXISTS public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz);

CREATE OR REPLACE FUNCTION public.apply_revenuecat_event(
  p_app_user_id uuid,
  p_is_premium boolean DEFAULT NULL,
  p_set_expires boolean DEFAULT false,
  p_expires_at timestamptz DEFAULT NULL,
  p_event_at timestamptz DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
  v_exists boolean;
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
  IF v_updated > 0 THEN
    RETURN 'applied';
  END IF;

  -- Aucune ligne touchée : soit l'événement est plus ancien que le dernier
  -- appliqué (rejeu, livraison dans le désordre : normal), soit le profil
  -- n'existe pas (anormal, le webhook doit être rejoué).
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_app_user_id
  ) INTO v_exists;

  RETURN CASE WHEN v_exists THEN 'stale' ELSE 'no_profile' END;
END;
$$;

COMMENT ON FUNCTION public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz)
  IS 'Applique un événement RevenueCat à un profil : applied / stale / no_profile.';

REVOKE ALL ON FUNCTION public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_revenuecat_event(uuid, boolean, boolean, timestamptz, timestamptz)
  TO service_role;
