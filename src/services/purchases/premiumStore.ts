import { useSyncExternalStore } from 'react';
import type { CustomerInfo } from 'react-native-purchases';
import { revenueCat } from './revenuecat';
import { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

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
  const merged = { ...state, ...next };
  if (
    merged.isPremium === state.isPremium &&
    merged.isLoading === state.isLoading
  ) {
    return;
  }
  state = merged;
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

function getIsLoading(): boolean {
  return state.isLoading;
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

export function useIsPremium(): boolean {
  return useSyncExternalStore(subscribe, getIsPremium, getIsPremium);
}

export function usePremiumLoading(): boolean {
  return useSyncExternalStore(subscribe, getIsLoading, getIsLoading);
}
