import type { CustomerInfo } from 'react-native-purchases';

export const PREMIUM_ENTITLEMENT_ID = 'premium';

export type SdkModule = Pick<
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
  // Purchases.configure(). Rend aussi le module, pour ne pas le recharger.
  let initPromise: Promise<SdkModule> | null = null;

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

  function ensureConfigured(): Promise<SdkModule> {
    if (!initPromise) {
      initPromise = (async () => {
        const sdk = await loadSdk();
        // Prod : ERROR (niveau le plus bas du SDK, pas de OFF) — Dev : DEBUG.
        sdk.default.setLogLevel(
          __DEV__ ? sdk.LOG_LEVEL.DEBUG : sdk.LOG_LEVEL.ERROR,
        );
        sdk.default.configure({ apiKey: apiKey! });
        return sdk;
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
    const { default: Purchases } = await ensureConfigured();
    return fn(Purchases);
  }

  function isPurchasesConfigured(): boolean {
    return !!apiKey;
  }

  /**
   * Rattache le SDK au compte connecté. Tout achat doit suivre ce `logIn` :
   * l'`app_user_id` doit être l'uuid Supabase pour que le webhook écrive
   * `profiles.is_premium` (docs/plan-revenuecat.md § 0).
   */
  async function loginRevenueCat(userId: string): Promise<void> {
    await withPurchases((Purchases) => Purchases.logIn(userId));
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

  /**
   * Abonnement au listener du SDK. Volontairement sans désabonnement : l'appel
   * unique (`premiumStore.initPremiumListener`) vit aussi longtemps que l'app.
   */
  function addCustomerInfoListener(cb: (info: CustomerInfo) => void): void {
    if (!apiKey) {
      return;
    }
    ensureConfigured()
      .then(({ default: Purchases }) =>
        Purchases.addCustomerInfoUpdateListener(cb),
      )
      .catch((e) => console.warn('[RevenueCat] listener error', e));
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
