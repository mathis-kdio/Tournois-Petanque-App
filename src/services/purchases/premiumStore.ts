import { useSyncExternalStore } from 'react';
import type { CustomerInfo } from 'react-native-purchases';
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

function getState(): PremiumState {
  return state;
}

export function getIsPremium(): boolean {
  return state.isPremium;
}

function hasPremiumEntitlement(info: CustomerInfo): boolean {
  return !!info.entitlements.active[PREMIUM_ENTITLEMENT_ID];
}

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
    console.warn('[premium] refresh error', e);
  } finally {
    setLoading(false);
  }
}

export function refreshPremium(): Promise<void> {
  if (!inFlightRefresh) {
    inFlightRefresh = doRefreshPremium().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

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

export function usePremium(): PremiumState {
  return useSyncExternalStore(subscribe, getState, getState);
}
