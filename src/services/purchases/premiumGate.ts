/**
 * Règle unique d'accès aux fonctions premium (aujourd'hui la synchro).
 *
 * Un seul endroit décide, et un seul endroit réagit :
 *  - `canRunSync` pour le code impératif (déclencheurs de synchro) ;
 *  - `usePremiumGate` pour React (état + réaction paywall/toast).
 *
 * Quatre états, volontairement distincts :
 *  - `granted` : abonnement connu côté SDK ;
 *  - `denied` : SDK configuré et pas d'abonnement → paywall possible ;
 *  - `pending` : statut en cours de lecture → ni conclusion ni action ;
 *  - `unavailable` : aucune clé RevenueCat → l'app ne peut pas conclure, la
 *    RLS serveur tranche (ouvrir un paywall serait un cul-de-sac).
 */

import { getAutoSyncEnabled } from '@/services/sync/autoSyncSetting';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import {
  getIsPremium,
  isPremiumAvailable,
  usePremiumState,
} from './premiumStore';

export type PremiumAccessState =
  'granted' | 'denied' | 'pending' | 'unavailable';

/** Déclencheur de synchro : seul l'automatique exige le réglage local. */
export type SyncTriggerKind = 'auto' | 'manual';

/**
 * La synchro est-elle autorisée pour ce déclencheur ?
 *
 * Toute synchro est réservée au premium ; les déclencheurs automatiques
 * exigent en plus le réglage local. Sans clé RevenueCat, on ne conclut pas et
 * on laisse partir la tentative : le serveur refuse avec `premium_required`.
 */
export async function canRunSync(trigger: SyncTriggerKind): Promise<boolean> {
  if (!isPremiumAvailable()) {
    return true;
  }
  if (!getIsPremium()) {
    return false;
  }
  return trigger === 'auto' ? getAutoSyncEnabled() : true;
}

/** Réaction à un refus premium : ouvrir le paywall ou laisser l'appelant agir. */
export type PremiumReaction = 'paywall' | 'none';

/**
 * État premium réactif et garde des actions premium.
 *
 * `guard()` renvoie true pour `granted` et `unavailable` (rien à vendre, le
 * serveur tranche), false pour `denied` et `pending` — avec navigation vers le
 * paywall dans le seul cas `denied` si la réaction le demande.
 */
export function usePremiumGate() {
  const { isPremium, isLoading } = usePremiumState();
  const { navigate } = useRouter();
  // Constante de build : la clé ne change pas à l'exécution.
  const isAvailable = isPremiumAvailable();
  const state: PremiumAccessState = !isAvailable
    ? 'unavailable'
    : isLoading
      ? 'pending'
      : isPremium
        ? 'granted'
        : 'denied';

  const guard = useCallback(
    (reaction: PremiumReaction = 'paywall') => {
      if (state === 'granted' || state === 'unavailable') {
        return true;
      }
      if (state === 'denied' && reaction === 'paywall') {
        navigate('/paywall');
      }
      return false;
    },
    [state, navigate],
  );

  return { isPremium, isLoading, isAvailable, state, guard };
}
