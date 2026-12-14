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
-- Aucun re-GRANT de colonne tant qu'aucun client n'écrit dans profiles :
-- `grep "from('profiles')" src/` ne renvoie aucun résultat, le bundle ne fait
-- que lire sa ligne. Les GRANT UPDATE (username, full_name, avatar_url,
-- website) / INSERT (id, ...) d'une version antérieure élargissaient donc la
-- surface pour rien, et une colonne renommée aurait fait échouer toute la
-- migration. Si un jour un client doit écrire son profil, passer par une RPC
-- SECURITY DEFINER (comme delete_own_account) plutôt que de rouvrir des
-- colonnes à authenticated.

REVOKE UPDATE, INSERT ON public.profiles FROM anon;

-- 2. Défense en profondeur : même si une policy ou un privilège était
--    réintroduit par erreur, un insert ou un update portant un JWT ne touche
--    pas au premium. L'INSERT est couvert aussi : les privilèges révoqués sont
--    la seule barrière aujourd'hui, or une policy ajoutée plus tard rouvrirait
--    la porte sans que ce trigger s'y oppose.
CREATE OR REPLACE FUNCTION public.protect_premium_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- auth.uid() est NULL pour service_role / postgres (webhook, migrations).
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      -- Un client ne peut pas se créer premium : les colonnes repartent des
      -- valeurs par défaut, quel que soit le payload.
      NEW.is_premium := false;
      NEW.premium_expires_at := NULL;
      NEW.revenuecat_app_user_id := NULL;
      NEW.premium_event_at := NULL;
    ELSE
      NEW.is_premium := OLD.is_premium;
      NEW.premium_expires_at := OLD.premium_expires_at;
      NEW.revenuecat_app_user_id := OLD.revenuecat_app_user_id;
      NEW.premium_event_at := OLD.premium_event_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_premium_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_premium_columns ON public.profiles;
CREATE TRIGGER protect_premium_columns
  BEFORE INSERT OR UPDATE ON public.profiles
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

-- 4. Le statut premium serveur n'a qu'une définition : public.is_premium()
--    (0005, grâce de 3 jours incluse). Pas de vue intermédiaire à maintenir.
--
--    profiles_owner_select (0001) couvre déjà le propriétaire ; le DROP
--    supprime la policy qu'une version antérieure de 0003 créait.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
