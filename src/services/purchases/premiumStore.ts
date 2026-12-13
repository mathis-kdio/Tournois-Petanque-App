import { useSyncExternalStore } from 'react';
import type { CustomerInfo } from 'react-native-purchases';
import { revenueCat } from './revenuecat';
import { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

export type PremiumState = { isPremium: boolean; isLoading: boolean };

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

/**
 * Époque de l'identité premium : incrémentée à chaque changement de compte ou
 * `logIn` appliqué. Une lecture commencée sous une époque antérieure n'écrit
 * plus l'état.
 */
let epoch = 0;

let inFlightRefresh: Promise<void> | null = null;

export function resetPremium(): void {
  // Invalide la lecture en vol **et** la déduplication : sinon le refresh qui
  // suit `logIn` réutiliserait la promesse anonyme.
  epoch += 1;
  inFlightRefresh = null;
  patch({
    isPremium: false,
    isLoading: revenueCat.isPurchasesConfigured(),
  });
}

/** Applique le `customerInfo` de `Purchases.logIn`, sans relecture réseau. */
export function applyLoginCustomerInfo(info: CustomerInfo): boolean {
  epoch += 1;
  inFlightRefresh = null;
  const isPremium = applyCustomerInfo(info);
  setLoading(false);
  return isPremium;
}

/** Referme le chargement quand aucun statut n'a pu être obtenu (échec du lien). */
export function settlePremiumLoading(): void {
  setLoading(false);
}

async function doRefreshPremium(epochAtStart: number): Promise<void> {
  if (!revenueCat.isPurchasesConfigured()) {
    setPremium(false);
    setLoading(false);
    return;
  }
  setLoading(true);
  try {
    const info = await revenueCat.getCustomerInfo();
    // Lecture démarrée sous une autre époque : autre compte ou état anonyme du
    // démarrage, elle n'écrase rien et ne referme pas le chargement courant.
    if (info && epochAtStart === epoch) {
      applyCustomerInfo(info);
    }
  } catch (e) {
    console.warn('[premium] refresh error', e);
  } finally {
    if (epochAtStart === epoch) {
      setLoading(false);
    }
  }
}

export function refreshPremium(): Promise<void> {
  if (!inFlightRefresh) {
    const epochAtStart = epoch;
    inFlightRefresh = doRefreshPremium(epochAtStart).finally(() => {
      // Libère la place seulement si aucune nouvelle époque n'a repris la main.
      if (epochAtStart === epoch) {
        inFlightRefresh = null;
      }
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
  void revenueCat
    .addCustomerInfoListener(applyCustomerInfo)
    .catch((e: unknown) => {
      // Échec d'import / de configuration : relâcher le drapeau pour permettre
      // une nouvelle tentative au prochain appel (revue #4).
      listenerInitialized = false;
      console.warn('[RevenueCat] listener error', e);
    });
  refreshPremium();
}

export function usePremiumState(): PremiumState {
  return useSyncExternalStore(subscribe, getState, getState);
}
