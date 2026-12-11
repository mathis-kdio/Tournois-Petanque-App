import type { CustomerInfo } from 'react-native-purchases';

export const PREMIUM_ENTITLEMENT_ID = 'premium';

type SdkModule = Pick<
  typeof import('react-native-purchases'),
  'default' | 'LOG_LEVEL'
>;
type PurchasesStatic = SdkModule['default'];

export interface RevenueCatDeps {
  apiKey: string | undefined;
  /** Résout le module SDK (import statique natif, import dynamique web). */
  loadSdk: () => Promise<SdkModule>;
  /**
   * Stratégie de "restore" :
   * - web : pas de store à synchroniser, relire le customerInfo suffit ;
   * - natif : Purchases.restorePurchases() synchronise avec l'App Store / Play Store.
   */
  restore: (Purchases: PurchasesStatic) => Promise<CustomerInfo>;
  /** true sur web (redemption links), false sur natif. */
  supportsWebRedemption: boolean;
}

/**
 * Logique RevenueCat commune aux plateformes. Les différences (clé API, façon
 * de charger le SDK, stratégie de restore, redemption web) sont injectées
 * via `deps` par revenuecat.ts (web) et revenuecat.native.ts (natif).
 */
export function createRevenueCat(deps: RevenueCatDeps) {
  const apiKey = deps.apiKey;
  let sdkPromise: Promise<SdkModule> | null = null;
  // Promesse d'initialisation partagée : toutes les API publiques l'attendent,
  // ce qui évite d'appeler le SDK avant Purchases.configure() (cf. _layout et
  // le retour du paywall web, qui s'exécutent au même tick).
  let initPromise: Promise<void> | null = null;

  const loadSdk = () => {
    if (!sdkPromise) {
      sdkPromise = deps.loadSdk().catch((e) => {
        // Import échoué (chunk réseau par ex.) : autoriser une nouvelle tentative.
        sdkPromise = null;
        throw e;
      });
    }
    return sdkPromise;
  };

  function ensureConfigured(): Promise<void> {
    if (!apiKey) {
      return Promise.resolve();
    }
    if (!initPromise) {
      initPromise = (async () => {
        const { default: Purchases, LOG_LEVEL } = await loadSdk();
        // Prod : ERROR (niveau le plus bas du SDK, pas de OFF) — Dev : DEBUG.
        Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.ERROR);
        Purchases.configure({ apiKey });
      })().catch((e) => {
        // Échec d'init : on autorise une nouvelle tentative au prochain appel.
        initPromise = null;
        throw e;
      });
    }
    return initPromise;
  }

  function isPurchasesConfigured(): boolean {
    return !!apiKey;
  }

  async function initRevenueCat(): Promise<void> {
    if (!apiKey) {
      return;
    }
    try {
      await ensureConfigured();
    } catch (e) {
      console.warn('[RevenueCat] init error', e);
    }
  }

  async function loginRevenueCat(
    userId: string,
  ): Promise<CustomerInfo | undefined> {
    if (!apiKey) {
      return undefined;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    const { customerInfo } = await Purchases.logIn(userId);
    return customerInfo;
  }

  async function logoutRevenueCat(): Promise<void> {
    if (!apiKey) {
      return;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    const currentId = await Purchases.getAppUserID();
    if (currentId.startsWith('$RCAnonymousID')) {
      return;
    }
    await Purchases.logOut();
  }

  async function getCustomerInfo(): Promise<CustomerInfo | undefined> {
    if (!apiKey) {
      return undefined;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    return Purchases.getCustomerInfo();
  }

  async function restorePurchases(): Promise<CustomerInfo | undefined> {
    if (!apiKey) {
      return undefined;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    return deps.restore(Purchases);
  }

  function addCustomerInfoListener(
    cb: (info: CustomerInfo) => void,
  ): () => void {
    if (!apiKey) {
      return () => {
        /* */
      };
    }
    let unsub: (() => void) | null = null;
    let cancelled = false;
    ensureConfigured()
      .then(() => loadSdk())
      .then(({ default: Purchases }) => {
        // Si l'appelant s'est désabonné avant la résolution, on ne s'abonne pas.
        if (cancelled) {
          return;
        }
        Purchases.addCustomerInfoUpdateListener(cb);
        unsub = () => Purchases.removeCustomerInfoUpdateListener(cb);
      })
      .catch((e) => console.warn('[RevenueCat] listener error', e));
    return () => {
      cancelled = true;
      unsub?.();
    };
  }

  async function redeemWebPurchaseFromUrl(url: string) {
    if (!deps.supportsWebRedemption || !apiKey) {
      return null;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    const redemption = await Purchases.parseAsWebPurchaseRedemption(url);
    if (!redemption) {
      return null;
    }
    return Purchases.redeemWebPurchase(redemption);
  }

  return {
    isPurchasesConfigured,
    initRevenueCat,
    loginRevenueCat,
    logoutRevenueCat,
    getCustomerInfo,
    restorePurchases,
    addCustomerInfoListener,
    redeemWebPurchaseFromUrl,
  };
}
