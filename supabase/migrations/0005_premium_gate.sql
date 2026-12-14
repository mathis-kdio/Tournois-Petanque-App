-- 0005 : barrière premium côté serveur — la synchro devient une règle RLS.
--
-- Le premium n'était vérifié que dans le bundle client (isSyncAllowed) : un
-- client modifié pouvait lire et écrire les tables de synchro sans abonnement.
--
-- Aucune policy existante n'est modifiée : on ajoute une policy RESTRICTIVE,
-- que Postgres combine en AND avec les permissives `*_owner`. L'isolation par
-- propriétaire est conservée, l'accès exige en plus un abonnement.
--
-- ⚠ Ne pas appliquer avant validation complète de la chaîne RevenueCat (webhook
-- déployé + secret posé + un achat SANDBOX sur un profil marqué `is_tester`,
-- voir 0007, qui met `is_premium` à true) : sinon la synchro de tous les
-- utilisateurs non premium est coupée. Un achat sandbox d'un compte non marqué
-- est ignoré par le webhook, c'est volontaire.
--
-- Invariant (docs/plan-revenuecat.md § 0) : app_user_id = profiles.id = auth.uid().

-- Abonnement actif : à vie (is_premium sans date) ou daté + 3 jours de grâce
-- (absorbe un webhook en retard). `is_premium` reste true après une EXPIRATION
-- naturelle et ne repasse à false qu'au REFUND ; l'exiger évite qu'une date
-- d'expiration orpheline accorde l'accès à elle seule.
--
-- SECURITY DEFINER : lecture de profiles sans repasser par la RLS (pas de
-- récursion), bornée à la ligne de l'appelant par auth.uid().
CREATE OR REPLACE FUNCTION public.is_premium()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT
      p.is_premium
      AND (
        p.premium_expires_at IS NULL
        OR p.premium_expires_at > pg_catalog.now() - interval '3 days'
      )
    FROM public.profiles p
    WHERE p.id = auth.uid()
  ), false);
$$;

REVOKE ALL ON FUNCTION public.is_premium() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_premium() TO authenticated;

-- Liste alignée sur SYNC_TABLES (src/services/sync/syncTables.ts) : toute
-- nouvelle table synchronisée doit être ajoutée ici.
--
-- `profiles` est exclue : un utilisateur sans abonnement doit pouvoir gérer son
-- compte et s'abonner. `delete_own_account()` est SECURITY DEFINER, non affectée.
--
-- ⚠ Conséquence de `FOR ALL` : la policy s'applique aussi aux DELETE. Un
-- utilisateur non abonné ne peut donc plus supprimer ses propres lignes des 9
-- tables (il ne les voit déjà plus). Sans effet aujourd'hui — les suppressions
-- passent par des tombstones en UPDATE et par `delete_own_account()` en
-- SECURITY DEFINER — mais toute purge côté client ajoutée plus tard doit
-- passer par un UPDATE de tombstone ou une RPC, jamais par un DELETE direct.
--
-- `(SELECT public.is_premium())` = InitPlan : évalué une fois par requête, pas
-- une fois par ligne (sans quoi la synchro s'effondre sur de gros volumes).
DO $$
DECLARE
  t text;
  synced_tables text[] := ARRAY[
    'tournoi',
    'equipe',
    'equipes_joueurs',
    'joueurs',
    'joueurs_listes',
    'listes_joueurs',
    'joueurs_suggestion',
    'terrains',
    'match'
  ];
BEGIN
  FOREACH t IN ARRAY synced_tables LOOP
    -- Écraser une policy homonyme est le but : tester l'existence sur le seul
    -- nom laissait passer une policy premium_required déjà présente en
    -- PERMISSIVE, auquel cas la barrière n'était jamais restrictive. DROP puis
    -- CREATE rend la migration réellement idempotente, y compris sur une policy
    -- mal formée. Aucun des deux ordres ne laisse de fenêtre sans policy en
    -- pratique : la transaction de migration est atomique.
    EXECUTE format('DROP POLICY IF EXISTS premium_required ON public.%I', t);
    -- USING : SELECT / UPDATE / DELETE — WITH CHECK : INSERT / UPDATE.
    EXECUTE format(
      'CREATE POLICY premium_required ON public.%I
         AS RESTRICTIVE
         FOR ALL
         TO authenticated
         USING ((SELECT public.is_premium()))
         WITH CHECK ((SELECT public.is_premium()))',
      t
    );
  END LOOP;
END $$;

-- Retour arrière :
--   DO $$
--   DECLARE t text;
--   BEGIN
--     FOREACH t IN ARRAY ARRAY['tournoi','equipe','equipes_joueurs','joueurs',
--       'joueurs_listes','listes_joueurs','joueurs_suggestion','terrains',
--       'match'] LOOP
--       EXECUTE format('DROP POLICY IF EXISTS premium_required ON public.%I', t);
--     END LOOP;
--   END $$;
-- public.is_premium() peut rester : sans les policies elle est sans effet.
