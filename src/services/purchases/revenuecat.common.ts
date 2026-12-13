import type { CustomerInfo } from 'react-native-purchases';

export const PREMIUM_ENTITLEMENT_ID = 'premium';

type SdkModule = Pick<
  typeof import('react-native-purchases'),
  'default' | 'LOG_LEVEL'
>;
type PurchasesStatic = SdkModule['default'];

interface RevenueCatDeps {
  apiKey: string | undefined;
  /** Résout le module SDK (import statique natif, import dynamique web). */
  loadSdk: () => Promise<SdkModule>;
  /** web : relire le customerInfo suffit ; natif : synchro App Store / Play. */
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
  // Attendue par toutes les API publiques : évite d'appeler le SDK avant
  // Purchases.configure().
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

  /**
   * Garde commune des API publiques : sans clé API, aucune n'appelle le SDK, et
   * aucune ne part avant `Purchases.configure()`.
   */
  async function withPurchases<T>(
    fn: (Purchases: PurchasesStatic) => Promise<T>,
  ): Promise<T | undefined> {
    if (!apiKey) {
      return undefined;
    }
    await ensureConfigured();
    const { default: Purchases } = await loadSdk();
    return fn(Purchases);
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

  /**
   * Rattache le SDK au compte connecté. Tout achat doit suivre ce `logIn` :
   * l'`app_user_id` doit être l'uuid Supabase pour que le webhook écrive
   * `profiles.is_premium` (docs/plan-revenuecat.md § 0).
   */
  function loginRevenueCat(userId: string): Promise<CustomerInfo | undefined> {
    return withPurchases(async (Purchases) => {
      const { customerInfo } = await Purchases.logIn(userId);
      return customerInfo;
    });
  }

  async function logoutRevenueCat(): Promise<void> {
    await withPurchases(async (Purchases) => {
      const currentId = await Purchases.getAppUserID();
      if (currentId.startsWith('$RCAnonymousID')) {
        return;
      }
      await Purchases.logOut();
    });
  }

  function getCustomerInfo(): Promise<CustomerInfo | undefined> {
    return withPurchases((Purchases) => Purchases.getCustomerInfo());
  }

  function restorePurchases(): Promise<CustomerInfo | undefined> {
    return withPurchases((Purchases) => deps.restore(Purchases));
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

  /** `null` si l'URL n'est pas un lien de redemption (rien à traiter). */
  async function redeemWebPurchaseFromUrl(url: string) {
    if (!deps.supportsWebRedemption) {
      return null;
    }
    const result = await withPurchases(async (Purchases) => {
      const redemption = await Purchases.parseAsWebPurchaseRedemption(url);
      return redemption ? Purchases.redeemWebPurchase(redemption) : null;
    });
    // `undefined` = clé API absente : aucun achat à rattacher.
    return result ?? null;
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
