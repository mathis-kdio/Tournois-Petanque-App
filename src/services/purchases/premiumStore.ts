import { useSyncExternalStore } from 'react';
import type { CustomerInfo } from 'react-native-purchases';
import { revenueCat } from './revenuecat';
import { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

export type PremiumState = {
  isPremium: boolean;
  isLoading: boolean;
  /**
   * URL de gestion de l'abonnement fournie par le SDK (`customerInfo`), null
   * si inconnue. Sur web, c'est le portail de facturation (Stripe).
   */
  managementUrl: string | null;
};

let state: PremiumState = {
  isPremium: false,
  isLoading: revenueCat.isPurchasesConfigured(),
  managementUrl: null,
};
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function patch(next: Partial<PremiumState>) {
  const merged = { ...state, ...next };
  if (
    merged.isPremium === state.isPremium &&
    merged.isLoading === state.isLoading &&
    merged.managementUrl === state.managementUrl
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

/**
 * true si une clé API RevenueCat est configurée.
 *
 * Distinct de `isPremium` : une build sans clé n'est pas une build « non
 * abonnée ». Sans clé, aucun achat ni aucune gestion n'est possible, donc les
 * entrées correspondantes sont masquées.
 */
export function isPremiumAvailable(): boolean {
  return revenueCat.isPurchasesConfigured();
}

function hasPremiumEntitlement(info: CustomerInfo): boolean {
  return !!info.entitlements.active[PREMIUM_ENTITLEMENT_ID];
}

/**
 * Époque de l'identité premium : incrémentée à chaque changement de compte ou
 * `logIn` appliqué. Une lecture commencée sous une époque antérieure n'écrit
 * plus l'état.
 */
let epoch = 0;

/** Époque courante, à capturer avant un `await` puis à passer à l'écrivain. */
export function getEpoch(): number {
  return epoch;
}

/**
 * Applique un `customerInfo` obtenu pour l'identité courante.
 *
 * `epochAtStart` est l'époque sous laquelle la donnée a été demandée : si elle
 * a changé depuis (autre compte, `resetPremium`), la donnée est périmée, l'état
 * n'est pas touché et c'est le premium courant qui est renvoyé — jamais celui
 * de la donnée reçue.
 *
 * Deux écrivains échappent à la garde, faute d'époque de départ observable :
 * le paywall natif (`onPurchaseCompleted` / `onRestoreCompleted`), dont le
 * `customerInfo` arrive dans un callback du SDK, et `addCustomerInfoListener`,
 * qui publie un événement « présent » : la valeur décrit l'identité courante au
 * moment où elle est publiée.
 */
export function applyCustomerInfo(
  info: CustomerInfo,
  epochAtStart: number = epoch,
): boolean {
  if (epochAtStart !== epoch) {
    return state.isPremium;
  }
  const isPremium = hasPremiumEntitlement(info);
  patch({ isPremium, managementUrl: info.managementURL ?? null });
  return isPremium;
}

let inFlightRefresh: Promise<void> | null = null;

export function resetPremium(): void {
  // Invalide la lecture en vol **et** la déduplication : sinon le refresh qui
  // suit `logIn` réutiliserait la promesse de la session précédente.
  epoch += 1;
  inFlightRefresh = null;
  patch({
    isPremium: false,
    isLoading: revenueCat.isPurchasesConfigured(),
    managementUrl: null,
  });
}

/**
 * Aligne l'état premium local sur le statut serveur (`is_premium()`), seule
 * autorité de la RLS.
 *
 * L'époque est incrémentée : une lecture SDK commencée avant cet alignement ne
 * doit pas le réécraser. Le prochain `refreshPremium` pourra rouvrir l'accès si
 * un achat aboutit — le serveur reste juge du droit.
 */
export function applyServerPremium(active: boolean): void {
  epoch += 1;
  inFlightRefresh = null;
  patch({ isPremium: active, isLoading: false });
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
    // Lecture démarrée sous une autre époque : autre compte, elle n'écrase rien
    // et ne referme pas le chargement courant.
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
  // Époque capturée avant l'await : une restauration partie sous un autre
  // compte ne doit pas écraser le statut du compte courant.
  const epochAtStart = getEpoch();
  const info = await revenueCat.restorePurchases();
  return info ? applyCustomerInfo(info, epochAtStart) : false;
}

let listenerInitialized = false;

/**
 * Abonne le listener du SDK (via `ensureConfigured`, qui configure RevenueCat).
 *
 * Aucune lecture n'est déclenchée ici : le statut premium arrive toujours avec
 * la session (`applyLoginCustomerInfo` sur le `customerInfo` de `logIn`, sinon
 * `refreshPremium()` depuis `SessionProvider`). Lire avant de connaître le
 * compte ne pourrait que renvoyer l'état anonyme du SDK, qui ne vaut jamais
 * premium (docs/plan-revenuecat.md § 0).
 */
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
}

export function usePremiumState(): PremiumState {
  return useSyncExternalStore(subscribe, getState, getState);
}
