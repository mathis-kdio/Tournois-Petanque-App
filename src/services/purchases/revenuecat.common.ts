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
  let configured = false;
  let sdkPromise: Promise<SdkModule> | null = null;
  const loadSdk = () => (sdkPromise ??= deps.loadSdk());

  function isPurchasesConfigured(): boolean {
    return !!deps.apiKey;
  }

  async function initRevenueCat(): Promise<void> {
    if (!deps.apiKey) {
      return;
    }
    if (configured) {
      return;
    }
    configured = true;
    const { default: Purchases, LOG_LEVEL } = await loadSdk();
    // Prod : ERROR (niveau le plus bas du SDK, pas de OFF) — Dev : DEBUG pour le debug.
    Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.ERROR);
    Purchases.configure({ apiKey: deps.apiKey });
  }

  async function loginRevenueCat(
    userId: string,
  ): Promise<CustomerInfo | undefined> {
    if (!isPurchasesConfigured()) {
      return undefined;
    }
    const { default: Purchases } = await loadSdk();
    const { customerInfo } = await Purchases.logIn(userId);
    return customerInfo;
  }

  async function logoutRevenueCat(): Promise<void> {
    if (!isPurchasesConfigured()) {
      return;
    }
    const { default: Purchases } = await loadSdk();
    const currentId = await Purchases.getAppUserID();
    if (currentId.startsWith('$RCAnonymousID')) {
      return;
    }
    await Purchases.logOut();
  }

  async function getCustomerInfo(): Promise<CustomerInfo | undefined> {
    if (!isPurchasesConfigured()) {
      return undefined;
    }
    const { default: Purchases } = await loadSdk();
    return Purchases.getCustomerInfo();
  }

  async function restorePurchases(): Promise<CustomerInfo | undefined> {
    if (!isPurchasesConfigured()) {
      return undefined;
    }
    const { default: Purchases } = await loadSdk();
    return deps.restore(Purchases);
  }

  function addCustomerInfoListener(
    cb: (info: CustomerInfo) => void,
  ): () => void {
    if (!isPurchasesConfigured()) {
      return () => {
        /* */
      };
    }
    let unsub: (() => void) | null = null;
    loadSdk().then(({ default: Purchases }) => {
      Purchases.addCustomerInfoUpdateListener(cb);
      unsub = () => Purchases.removeCustomerInfoUpdateListener(cb);
    });
    return () => {
      unsub?.();
    };
  }

  async function redeemWebPurchaseFromUrl(url: string) {
    if (!deps.supportsWebRedemption || !isPurchasesConfigured()) {
      return null;
    }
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
