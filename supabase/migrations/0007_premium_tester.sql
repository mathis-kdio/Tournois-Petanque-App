-- 0007 : ouvre le statut sandbox aux seuls comptes de test.
--
-- Le webhook ignore les événements dont `environment` n'est pas PRODUCTION
-- (vente réelle). Un testeur TestFlight achète donc en SANDBOX : le SDK voit
-- l'entitlement, mais `profiles.is_premium` restait false, la synchro était
-- refusée et la checklist de 0005 (« un achat sandbox qui met is_premium à
-- true ») était inatteignable.
--
-- La parade n'est pas d'accepter SANDBOX pour tout le monde (un statut de test
-- écrirait du premium réel en base de production) mais de marquer les comptes
-- de test : seule une ligne `profiles.is_tester` écrite par le service_role
-- autorise le webhook à appliquer un événement SANDBOX.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_tester boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.is_tester
  IS 'Compte de test : autorise le webhook à appliquer les événements SANDBOX. Service_role uniquement.';

-- 1. La colonne entre dans la liste protégée : le trigger de 0004 ne la
--    connaissait pas. On recrée la fonction entière (c'est la définition qui
--    fait foi), en gardant la branche INSERT de 0004.
CREATE OR REPLACE FUNCTION public.protect_premium_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- auth.uid() est NULL pour service_role / postgres (webhook, migrations).
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_premium := false;
      NEW.premium_expires_at := NULL;
      NEW.revenuecat_app_user_id := NULL;
      NEW.premium_event_at := NULL;
      NEW.is_tester := false;
    ELSE
      NEW.is_premium := OLD.is_premium;
      NEW.premium_expires_at := OLD.premium_expires_at;
      NEW.revenuecat_app_user_id := OLD.revenuecat_app_user_id;
      NEW.premium_event_at := OLD.premium_event_at;
      NEW.is_tester := OLD.is_tester;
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

-- 2. Retour arrière :
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS is_tester;
--   puis rejouer la définition de protect_premium_columns de 0004.
