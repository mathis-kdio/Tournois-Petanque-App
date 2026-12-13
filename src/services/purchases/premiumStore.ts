import type { CustomerInfo } from 'react-native-purchases';
import { useSyncExternalStore } from 'react';
import { PREMIUM_ENTITLEMENT_ID, revenueCat } from './revenuecat';

let isPremium = false;
let isLoading = revenueCat.isPurchasesConfigured();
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

export function getIsPremium(): boolean {
  return isPremium;
}

function getIsLoading(): boolean {
  return isLoading;
}

/** L'entitlement premium est-il actif dans ce `customerInfo` ? */
export function hasPremiumEntitlement(info: CustomerInfo): boolean {
  return !!info.entitlements.active[PREMIUM_ENTITLEMENT_ID];
}

/**
 * Applique un `customerInfo` déjà en main (listener SDK, paywall, restore) :
 * évite un aller-retour réseau pour relire ce que l'appelant vient de recevoir.
 */
export function applyCustomerInfo(info: CustomerInfo): void {
  setPremium(hasPremiumEntitlement(info));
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

let listenerInitialized = false;

export function initPremiumListener(): void {
  if (!revenueCat.isPurchasesConfigured()) {
    setLoading(false);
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

export function usePremium() {
  const premium = useSyncExternalStore(subscribe, getIsPremium, () => false);
  const loading = useSyncExternalStore(subscribe, getIsLoading, () => false);
  return { isPremium: premium, isLoading: loading, refresh: refreshPremium };
}
