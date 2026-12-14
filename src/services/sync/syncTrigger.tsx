/**
 * Déclencheurs de synchronisation.
 *
 * Hook React à monter à la racine (composant `SyncTrigger`, placé dans
 * `_layout.tsx` après `DatabaseInitializer` — la base doit être prête) :
 *  - Ouverture de l'app / login → adoption puis cycle complet
 *    pull() + push() ; au login sur un nouvel appareil ou un changement de
 *    compte, écran « Récupération de vos données... » pendant le premier pull ;
 *  - Chaque écriture (repositories → stampForSync → writeBus) → push()
 *    debouncé (2 s), uniquement si en ligne ;
 *  - Retour du réseau (NetInfo) → cycle complet ;
 *  - Mise en avant de l'app (AppState → active) → cycle si > 5 min ;
 *  - Pull-to-refresh manuel (écrans de liste, via SyncRefreshContext) →
 *    cycle complet, raison « manual_refresh » ; la garde hors ligne
 *    (NetInfo + toast) est faite côté UI dans useManualRefresh.
 *
 * Si l'appareil a des écritures hors ligne ET que le compte distant a déjà
 * des données, un dialogue propose « fusionner » ou « remplacer »;
 * les cycles sont suspendus jusqu'au choix.
 *
 * Un verrou (mutex) dans syncEngine empêche deux opérations concurrentes.
 * Les écritures UI ne sont jamais bloquées (SQLite local d'abord, toujours).
 */

import { useAuth } from '@/components/supabase/SessionProvider';
import { onSyncWrite } from '@/db/sync/writeBus';
import { canRunSync } from '@/services/purchases/premiumGate';
import {
  applyServerPremium,
  refreshPremium,
  usePremiumState,
} from '@/services/purchases/premiumStore';
import { AccountDeletedDialog } from '@/services/sync/components/AccountDeletedDialog';
import { AdoptionDialog } from '@/services/sync/components/AdoptionDialog';
import { RecoveringOverlay } from '@/services/sync/components/RecoveringOverlay';
import { ServerPremiumRefusedToast } from '@/services/sync/components/ServerPremiumRefusedToast';
import type { AdoptionPrompt } from '@/services/sync/components/types';
import {
  adoptMerge,
  adoptReplace,
  forceLogoutAndPurge,
  prepareLoginSync,
  type LoginSyncPlan,
} from '@/services/sync/syncAccount';
import {
  isServerPremiumActive,
  isSyncRunning,
  push,
  syncCycle,
  updateClockOffset,
} from '@/services/sync/syncEngine';
import NetInfo from '@react-native-community/netinfo';

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert, AppState, AppStateStatus } from 'react-native';
import { useTranslation } from 'react-i18next';

// ─── Constantes ──────────────────────────────────────────────────────────────

const DEBOUNCE_MS = 2_000;
const STALE_THRESHOLD_MS = 5 * 60 * 1_000; // 5 minutes
const PUSH_RETRY_MS = 1_000; // retry si un cycle tourne au moment du push
const PUSH_RETRY_MAX = 10;

// ─── Contexte pull-to-refresh ────────────────────────────────────────────────

export interface SyncRefreshContextValue {
  /** Lance un cycle complet (pull + push) à la demande de l'utilisateur. */
  refresh: () => Promise<void>;
  /** Un cycle de synchro est en cours (automatique ou manuel). */
  isSyncing: boolean;
}

const SyncRefreshContext = createContext<SyncRefreshContextValue | null>(null);

/**
 * Accès au pull-to-refresh manuel depuis les écrans de liste.
 * Hors provider (tests), retourne des no-op.
 */
export function useSyncRefresh(): SyncRefreshContextValue {
  return (
    use(SyncRefreshContext) ?? {
      refresh: async () => {
        /**/
      },
      isSyncing: false,
    }
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Déclenche automatiquement les cycles de sync et pilote l'adoption au login.
 * Retourne `triggerPush` pour forcer un push debouncé manuellement, l'état
 * d'adoption (dialogue de choix) et l'état « récupération des données ».
 */
export function useSyncTrigger() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id;
  const { isPremium } = usePremiumState();

  const lastSyncRef = useRef<number>(0);
  const isOnlineRef = useRef<boolean>(true);
  const triggerPushRef = useRef<() => void>(() => {
    /* */
  });
  const adoptionPromptRef = useRef<AdoptionPrompt | null>(null);
  /**
   * Plan de login déjà calculé, par compte : prepareLoginSync n'est pas
   * idempotent (le premier passage consomme l'état « nouvel appareil »), donc
   * il ne doit être exécuté qu'une fois par userId.
   */
  const loginPlanRef = useRef<{ userId: string; plan: LoginSyncPlan } | null>(
    null,
  );
  /**
   * Ref miroir de `isRecovering` : `onProgress` est appelé à chaque page de
   * pull (plusieurs fois par seconde sur un premier pull volumineux) et ne
   * doit provoquer un rendu que pendant l'overlay de récupération.
   */
  const recoveringRef = useRef(false);

  const [adoptionPrompt, setAdoptionPrompt] = useState<AdoptionPrompt | null>(
    null,
  );
  const [isRecovering, setIsRecovering] = useState(false);
  const [recoveredCount, setRecoveredCount] = useState(0);
  const [accountDeleted, setAccountDeleted] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  /**
   * Compteur de refus serveur avec désaccord d'état : chaque incrément déclenche
   * un toast explicatif (voir `ServerPremiumRefusedToast`).
   */
  const [premiumRefusals, setPremiumRefusals] = useState(0);

  /**
   * Met à jour `isRecovering` et son ref miroir d'un seul geste : l'état pilote
   * l'affichage de l'overlay, le ref filtre la progression. Passer par une
   * fonction (et non par un effet de synchronisation) garantit que le ref est
   * déjà à jour quand le cycle démarre juste après.
   */
  const setRecovering = useCallback((value: boolean) => {
    recoveringRef.current = value;
    setIsRecovering(value);
  }, []);

  /**
   * Cycle complet. `trigger: 'auto'` (défaut) exige en plus le réglage
   * « synchro auto » ; `'manual'` (action explicite de l'utilisateur) n'exige
   * que le premium.
   */
  const runCycle = useCallback(
    async (reason: string, trigger: 'auto' | 'manual' = 'auto') => {
      if (!userId) return;
      // Trois appelants sur quatre n'attendent pas cette promesse (AppState,
      // NetInfo, bouton de rafraîchissement) : sans ce try/catch, un rejet de
      // `syncCycle` finissait en « Unhandled promise rejection ».
      let syncing = false;
      try {
        // Règle unique (premium + réglage pour l'automatique), portée par
        // `premiumGate`.
        const allowed = await canRunSync(trigger);
        if (!allowed) return;
        // Adoption en attente de choix → suspendre les cycles automatiques
        // (le choix de l'utilisateur déclenchera la synchro adaptée).
        if (adoptionPromptRef.current) return;

        console.log(`[sync] cycle triggered: ${reason}`);
        setIsSyncing(true);
        syncing = true;
        setRecoveredCount(0);
        const result = await syncCycle({
          userId,
          // La progression n'alimente l'overlay que pendant la récupération :
          // hors overlay, personne ne l'affiche et chaque page de pull
          // provoquerait un rendu inutile des écrans sous le provider.
          onProgress: (n) => {
            if (recoveringRef.current) setRecoveredCount(n);
          },
        });

        if (result.accountDeleted) {
          // Le compte a été supprimé depuis un autre appareil : les données
          // locales ne pourront jamais être synchronisées. Purge forcée et
          // dialogue explicatif (une seule fois).
          setAccountDeleted(true);
          try {
            await forceLogoutAndPurge(userId);
          } catch (err) {
            console.warn(
              '[sync] purge après suppression distante du compte:',
              err,
            );
          }
          return;
        }

        if (result.premiumRequired) {
          // Le serveur a refusé le cycle faute d'abonnement (policy RLS sur le
          // push, ou pull vide avec is_premium() = false). L'état local peut
          // encore afficher Premium — achat expiré depuis un autre appareil,
          // webhook RevenueCat en retard, achat sandbox — et l'écart serait
          // durable et invisible : on interroge `is_premium()`, seule autorité
          // de la RLS, et on aligne l'UI dessus.
          //
          // `undefined` (RPC absente, hors ligne) : on ne conclut pas, l'état
          // local reste inchangé. lastSyncRef reste inchangé : le cycle a des
          // erreurs, il sera rejoué au prochain déclencheur.
          const serverPremium = await isServerPremiumActive();
          if (serverPremium === false) {
            applyServerPremium(false);
            setPremiumRefusals((count) => count + 1);
            console.warn(
              '[sync] abonnement Premium refusé par le serveur : état local aligné',
            );
          } else {
            console.warn(
              '[sync] abonnement Premium refusé sans désaccord serveur :',
              serverPremium,
            );
          }
        }

        if (result.errors.length > 0) {
          // Cycle partiel : on ne marque pas le sync comme à jour, pour que le
          // prochain AppState → active (ou retour réseau) relance un cycle
          // complet au lieu d'attendre le seuil de 5 min.
          console.warn(`[sync] errors:`, result.errors);
        } else {
          lastSyncRef.current = Date.now();
          await updateClockOffset(userId);
        }
      } catch (err) {
        // Cycle interrompu : ne pas dater la synchro, le prochain déclencheur
        // (AppState, retour réseau, bouton) doit réessayer tout de suite.
        lastSyncRef.current = 0;
        console.warn(`[sync] cycle en échec (${reason}):`, err);
      } finally {
        if (syncing) {
          setIsSyncing(false);
        }
      }
    },
    [userId],
  );

  const runPush = useCallback(
    async (reason: string) => {
      if (!userId) return;
      // Push automatique = synchro automatique : même règle que le cycle.
      if (!(await canRunSync('auto'))) return;

      console.log(`[sync] push triggered: ${reason}`);
      const result = await push({ userId });

      if (result.errors.length > 0) {
        console.warn(`[sync] push errors:`, result.errors);
      }
    },
    [userId],
  );

  // ─── 0. Réinitialisation à chaque changement de compte ─────────────────────
  // Ces états décrivent une session utilisateur : ils ne doivent pas survivre
  // à un changement de compte. Un prompt d'adoption armé avant un logout
  // bloquerait sinon silencieusement tous les cycles du compte suivant
  // (`if (adoptionPromptRef.current) return`), et AccountDeletedDialog
  // — dont la fermeture est un no-op — resterait ouvert après le signOut.
  //
  // react-hooks/set-state-in-effect vise les cascades de rendus d'un effet de
  // synchronisation : ici la réinitialisation n'a lieu qu'au changement
  // d'identité (une fois par compte), et l'alternative préconisée par React
  // (un composant keyé par userId, donc remonté) sortirait du périmètre.
  useEffect(() => {
    adoptionPromptRef.current = null;
    // Le plan de login mémorisé ne survit pas à un changement de compte. La
    // remise à zéro vit ici, et non dans la cleanup de l'effet de login : cet
    // effet-là est aussi rejoué à chaque transition de `isPremium`, et la
    // cleanup effacerait alors le plan que la mémoïsation doit justement
    // réutiliser (P6).
    loginPlanRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAdoptionPrompt(null);
    setAccountDeleted(false);
    setRecovering(false);
    setRecoveredCount(0);
    lastSyncRef.current = 0;
  }, [userId, setRecovering]);

  // ─── 1. Ouverture de l'app / login : adoption puis cycle ────────────────────
  // Le timer de debounce vit dans la portée de l'effet : la cleanup ferme
  // dessus directement au lieu de lire un ref mutable, ce qui garantit que
  // le bon timer est annulé même si triggerPush a été appelé entre-temps.
  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    (async () => {
      let plan: LoginSyncPlan | null = null;
      try {
        // Adoption AVANT tout cycle : purge des lignes syncées du compte
        // précédent, éventuel choix « fusionner / remplacer ».
        //
        // Volontairement hors du gate premium : sans elle, un appareil partagé
        // garde les données du compte d'avant pour un utilisateur non abonné.
        //
        // Mémoïsé par compte : l'effet est rejoué à chaque transition de
        // isPremium, or prepareLoginSync n'est pas idempotent — le premier
        // passage consomme l'état « nouvel appareil » (purge + propriétaire
        // enregistré), le second verrait isNewLogin === false et l'overlay
        // « Récupération de vos données » ne s'afficherait jamais. Au
        // démarrage, isPremium vaut false avant le chargement du statut.
        if (loginPlanRef.current?.userId !== userId) {
          loginPlanRef.current = {
            userId,
            plan: await prepareLoginSync(userId),
          };
        }
        plan = loginPlanRef.current.plan;
      } catch (err) {
        console.warn('[sync] sync de login échouée:', err);
      }

      if (cancelled) return;

      // Les cycles, eux, restent réservés au premium : l'adoption est faite et
      // la RLS refuserait de toute façon la lecture.
      if (!isPremium || plan === null) {
        setRecovering(false);
        return;
      }

      if (plan.needsChoice) {
        const prompt = { userId, plan };
        adoptionPromptRef.current = prompt;
        setAdoptionPrompt(prompt);
      } else {
        // Login sur un nouvel appareil / changement de compte avec données
        // distantes → premier pull potentiellement long : écran dédié.
        if (plan.isNewLogin && plan.remoteHasData) {
          setRecovering(true);
        }

        try {
          await runCycle('app_open');
        } catch (err) {
          console.warn('[sync] sync de login échouée:', err);
        }
      }
      if (!cancelled) setRecovering(false);
    })();

    triggerPushRef.current = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        firePush(PUSH_RETRY_MAX);
      }, DEBOUNCE_MS);
    };

    const firePush = (retriesLeft: number) => {
      // Adoption en attente de choix (« fusionner » / « remplacer ») :
      // ne rien pousser tant que la décision n'est pas prise — sinon des
      // données locales seraient envoyées au nouveau compte avant que
      // l'utilisateur ait choisi « remplacer ».
      if (adoptionPromptRef.current) return;

      // Un cycle est en cours → réessayer un peu plus tard plutôt que
      // d'abandonner (sinon l'écriture resterait en outbox jusqu'au
      // prochain déclencheur).
      if (isSyncRunning()) {
        if (retriesLeft > 0) {
          timer = setTimeout(() => firePush(retriesLeft - 1), PUSH_RETRY_MS);
        }
        return;
      }

      // Push uniquement si en ligne; hors ligne, l'outbox
      // conserve la ligne jusqu'au cycle de retour réseau.
      if (!isOnlineRef.current) return;

      runPush('write_debounce');
    };

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [userId, isPremium, runCycle, runPush, setRecovering]);

  const triggerPush = useCallback(() => triggerPushRef.current(), []);

  /** Applique le choix d'adoption et relance la synchro. */
  const confirmAdoption = async (choice: 'merge' | 'replace') => {
    const prompt = adoptionPromptRef.current;
    if (!prompt) return;

    adoptionPromptRef.current = null;
    setAdoptionPrompt(null);
    setRecoveredCount(0);
    setRecovering(true);

    // Le compteur de l'overlay est alimenté par le pull d'adoption, comme par
    // le cycle normal : sans cela il restait à 0 pendant la récupération la
    // plus longue de l'application, juste après une purge.
    const onProgress = (received: number) => setRecoveredCount(received);

    try {
      const result =
        choice === 'merge'
          ? await adoptMerge(prompt.userId, { onProgress })
          : await adoptReplace(prompt.userId, { onProgress });

      // L'échec ne doit pas être avalé : après un « remplacer », l'utilisateur
      // croit avoir récupéré ses données. Le refus premium emprunte le toast
      // dédié (même signal que le refus d'un cycle) ; les autres erreurs sont
      // explicitées.
      if (result.premiumRequired) {
        setPremiumRefusals((count) => count + 1);
      } else if (result.errors.length > 0) {
        Alert.alert(t('sync_echouee', { erreur: result.errors.join('\n') }));
      }
    } catch (err) {
      console.warn('[sync] adoption échouée:', err);
      Alert.alert(
        t('erreur_inattendue', {
          erreur: err instanceof Error ? err.message : String(err),
        }),
      );
    }
    setRecovering(false);
  };

  // ─── 2. Écriture locale (repositories → stampForSync → writeBus) ──────────
  useEffect(() => {
    if (!userId) return;
    return onSyncWrite(() => triggerPush());
  }, [userId, triggerPush]);

  // ─── 3. NetInfo : connectivité + cycle complet au retour du réseau ─────────
  useEffect(() => {
    if (!userId) return;

    // État initial — l'addEventListener ne notifie pas au montage.
    let cancelled = false;
    NetInfo.fetch().then((state) => {
      if (cancelled) return;
      isOnlineRef.current =
        state.isConnected === true && state.isInternetReachable !== false;
    });

    const unsubscribe = NetInfo.addEventListener((state) => {
      const online =
        state.isConnected === true && state.isInternetReachable !== false;
      const wasOnline = isOnlineRef.current;
      isOnlineRef.current = online;

      if (online && !wasOnline) {
        void refreshPremium().then(() => runCycle('network_restored'));
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, runCycle]);

  // ─── 4. Mise en avant de l'app (AppState → active) ────────────────────────
  useEffect(() => {
    if (!userId) return;

    const subscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState !== 'active') return;

        const elapsed = Date.now() - lastSyncRef.current;
        if (elapsed > STALE_THRESHOLD_MS) {
          runCycle('app_active_stale');
        }
      },
    );

    return () => subscription.remove();
  }, [userId, runCycle]);

  /** Pull-to-refresh manuel : cycle complet à la demande d'un écran de liste. */
  const refresh = useCallback(
    () => runCycle('manual_refresh', 'manual'),
    [runCycle],
  );

  return {
    triggerPush,
    refresh,
    isSyncing,
    adoptionPrompt,
    confirmAdoption,
    isRecovering,
    recoveredCount,
    accountDeleted,
    premiumRefusals,
  };
}

// ─── Composant racine ─────────────────────────────────────────────────────────

/**
 * Monte les déclencheurs de sync à la racine de l'app.
 * À placer dans `_layout.tsx`, à l'intérieur d'`AuthProvider` (pour useAuth)
 * et de `DatabaseInitializer` (les écritures supposent la base prête).
 * Englobe les écrans (`children`) dans le `SyncRefreshContext.Provider`
 * pour leur exposer le pull-to-refresh manuel (raison « manual_refresh »).
 *
 * Rend les composants d'UI extraits dans `./components/` (RecoveringOverlay,
 * AccountDeletedDialog, AdoptionDialog), plus les écrans (`children`) dans
 * le `SyncRefreshContext.Provider` pour le pull-to-refresh manuel.
 */
export function SyncTrigger({ children }: { children?: ReactNode }) {
  const {
    refresh,
    isSyncing,
    adoptionPrompt,
    confirmAdoption,
    isRecovering,
    recoveredCount,
    accountDeleted,
    premiumRefusals,
  } = useSyncTrigger();

  // Valeur stable tant que rien ne change : sans mémoïsation, chaque rendu de
  // SyncTrigger (progression du pull, ouverture d'un dialogue) re-rendrait tous
  // les écrans consommateurs du contexte.
  const contextValue = useMemo(
    () => ({ refresh, isSyncing }),
    [refresh, isSyncing],
  );

  return (
    <SyncRefreshContext.Provider value={contextValue}>
      <RecoveringOverlay
        isRecovering={isRecovering}
        recoveredCount={recoveredCount}
      />
      <AccountDeletedDialog isOpen={accountDeleted} />
      <AdoptionDialog prompt={adoptionPrompt} onConfirm={confirmAdoption} />
      <ServerPremiumRefusedToast count={premiumRefusals} />
      {children}
    </SyncRefreshContext.Provider>
  );
}
