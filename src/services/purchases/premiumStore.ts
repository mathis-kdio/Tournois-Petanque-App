import type { CustomerInfo } from 'react-native-purchases';
import { useSyncExternalStore } from 'react';
import { PREMIUM_ENTITLEMENT_ID, revenueCat } from './revenuecat';

/** État premium : un seul snapshot pour tout le module. */
type PremiumState = { isPremium: boolean; isLoading: boolean };

let state: PremiumState = {
  isPremium: false,
  isLoading: revenueCat.isPurchasesConfigured(),
};
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

/** Ne notifie que si un champ change réellement (évite les rendus inutiles). */
function patch(next: Partial<PremiumState>) {
  if (
    next.isPremium === state.isPremium &&
    next.isLoading === state.isLoading
  ) {
    return;
  }
  state = { ...state, ...next };
  emit();
}

function setPremium(isPremium: boolean) {
  patch({ isPremium });
}

function setLoading(isLoading: boolean) {
  patch({ isLoading });
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Snapshot stable : même référence tant que rien n'a changé. */
function getState(): PremiumState {
  return state;
}

export function getIsPremium(): boolean {
  return state.isPremium;
}

/** L'entitlement premium est-il actif dans ce `customerInfo` ? */
function hasPremiumEntitlement(info: CustomerInfo): boolean {
  return !!info.entitlements.active[PREMIUM_ENTITLEMENT_ID];
}

/**
 * Applique un `customerInfo` déjà en main (listener SDK, paywall, restore) :
 * évite un aller-retour réseau pour relire ce que l'appelant vient de recevoir.
 *
 * Renvoie l'état appliqué, pour que l'appelant n'ait pas à refaire le test
 * d'entitlement que cette fonction vient de faire.
 */
export function applyCustomerInfo(info: CustomerInfo): boolean {
  const isPremium = hasPremiumEntitlement(info);
  setPremium(isPremium);
  return isPremium;
}

export function resetPremium(): void {
  patch({
    isPremium: false,
    isLoading: revenueCat.isPurchasesConfigured(),
  });
}

let inFlightRefresh: Promise<void> | null = null;

async function doRefreshPremium(): Promise<void> {
  if (!revenueCat.isPurchasesConfigured()) {
    setPremium(false);
    setLoading(false);
    return;
  }
  setLoading(true);
  try {
    const info = await revenueCat.getCustomerInfo();
    if (info) {
      applyCustomerInfo(info);
    }
  } catch (e) {
    // Erreur transitoire : conserver l'état plutôt que retirer le premium.
    console.warn('[premium] refresh error', e);
  } finally {
    setLoading(false);
  }
}

/** Les appels concurrents partagent la même requête en vol. */
export function refreshPremium(): Promise<void> {
  if (!inFlightRefresh) {
    inFlightRefresh = doRefreshPremium().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

/**
 * Restaure les achats puis applique le résultat. La sentinelle `undefined` de
 * `restorePurchases` (clé API absente) reste confinée ici : l'appelant reçoit
 * simplement l'état premium obtenu.
 */
export async function restoreAndApply(): Promise<boolean> {
  const info = await revenueCat.restorePurchases();
  return info ? applyCustomerInfo(info) : false;
}

let listenerInitialized = false;

export function initPremiumListener(): void {
  if (!revenueCat.isPurchasesConfigured()) {
    return;
  }
  // StrictMode / Fast Refresh : un seul abonnement au listener.
  if (listenerInitialized) {
    return;
  }
  listenerInitialized = true;
  revenueCat.addCustomerInfoListener(applyCustomerInfo);
  refreshPremium();
}

/**
 * État premium réactif. Un seul `useSyncExternalStore` : `isPremium` et
 * `isLoading` sont publiés ensemble, donc un abonnement par composant.
 */
export function usePremium(): PremiumState {
  return useSyncExternalStore(subscribe, getState, getState);
}
