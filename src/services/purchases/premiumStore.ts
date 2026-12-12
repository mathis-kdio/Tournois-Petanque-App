import { useSyncExternalStore } from 'react';
import type { CustomerInfo } from 'react-native-purchases';
import {
  addCustomerInfoListener,
  getCustomerInfo,
  isPurchasesConfigured,
  PREMIUM_ENTITLEMENT_ID,
} from './revenuecat';

let isPremium = false;
let isLoading = isPurchasesConfigured();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function setPremium(v: boolean) {
  if (isPremium !== v) {
    isPremium = v;
    emit();
  }
}

function setLoading(v: boolean) {
  if (isLoading !== v) {
    isLoading = v;
    emit();
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getIsPremium(): boolean {
  return isPremium;
}

export { getIsPremium };

function getIsLoading(): boolean {
  return isLoading;
}

let inFlightRefresh: Promise<void> | null = null;

async function doRefreshPremium(): Promise<void> {
  if (!isPurchasesConfigured()) {
    setPremium(false);
    setLoading(false);
    return;
  }
  setLoading(true);
  try {
    const info = await getCustomerInfo();
    setPremium(!!info?.entitlements.active[PREMIUM_ENTITLEMENT_ID]);
  } catch (e) {
    // Erreur transitoire (hors ligne, 5xx) : on conserve l'état précédent
    // plutôt que de retirer le premium à un abonné.
    console.warn('[premium] refresh error', e);
  } finally {
    setLoading(false);
  }
}

/**
 * Rafraîchit le statut premium. Les appels concurrents (login + listener +
 * restore) partagent la même requête en vol au lieu d'en lancer plusieurs.
 */
export function refreshPremium(): Promise<void> {
  if (!inFlightRefresh) {
    inFlightRefresh = doRefreshPremium().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

let listenerInitialized = false;

export function initPremiumListener(): void {
  if (!isPurchasesConfigured()) {
    setLoading(false);
    return;
  }
  // StrictMode / Fast Refresh : un seul abonnement au listener.
  if (listenerInitialized) {
    return;
  }
  listenerInitialized = true;
  addCustomerInfoListener((info: CustomerInfo) => {
    setPremium(!!info.entitlements.active[PREMIUM_ENTITLEMENT_ID]);
  });
  refreshPremium();
}

export function usePremium() {
  const premium = useSyncExternalStore(subscribe, getIsPremium, () => false);
  const loading = useSyncExternalStore(subscribe, getIsLoading, () => false);
  return { isPremium: premium, isLoading: loading, refresh: refreshPremium };
}
