import type {
  CustomerInfo,
  WebPurchaseRedemptionResultType,
} from 'react-native-purchases';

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
 * Résultat d'une tentative de redemption, explicite pour l'appelant : « rien à
 * traiter », « à retenter » et « échec définitif » n'ont pas la même réaction
 * attendue (l'URL de retour est nettoyée ou conservée selon les cas).
 */
export type RedemptionOutcome =
  /** Pas un lien de redemption, ou plateforme/configuration sans redemption. */
  | 'ignored'
  /** Clé API absente : le SDK n'a jamais été configuré, rien n'a été tenté. */
  | 'unconfigured'
  /** Achat rattaché au compte. */
  | 'redeemed'
  /** Échec transitoire : laisser l'URL intacte pour un nouvel essai. */
  | 'retryable'
  /** Lien expiré : jeton mort, nettoyer l'URL. */
  | 'expired'
  /** Achat rattaché à un autre compte : le jeton reste valable, le signaler. */
  | 'belongs-to-other-user'
  /** Jeton invalide : nettoyer l'URL pour ne pas retenter en boucle. */
  | 'failed';

/**
 * Résultat d'une redemption : l'issue, plus le `customerInfo` fourni par le SDK
 * quand l'achat vient d'être rattaché (à appliquer sans relecture réseau).
 */
export type RedemptionResult = {
  outcome: RedemptionOutcome;
  customerInfo?: CustomerInfo;
};

/**
 * `Record` exhaustif sur l'enum du SDK : un nouveau membre casse la compilation
 * ici plutôt que de tomber silencieusement dans une branche par défaut.
 */
const REDEMPTION_OUTCOME: Record<
  WebPurchaseRedemptionResultType,
  RedemptionOutcome
> = {
  SUCCESS: 'redeemed',
  ERROR: 'retryable',
  PURCHASE_BELONGS_TO_OTHER_USER: 'belongs-to-other-user',
  INVALID_TOKEN: 'failed',
  EXPIRED: 'expired',
};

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
    // Copie locale : c'est la seule façon de garder le type `string` dans la
    // closure asynchrone (la garde `!apiKey` des appelants ne se propage pas).
    const key = apiKey;
    if (!key) {
      return Promise.reject(new Error('[RevenueCat] clé API absente'));
    }
    if (!initPromise) {
      initPromise = (async () => {
        const sdk = await loadSdk();
        // Prod : ERROR (niveau le plus bas du SDK, pas de OFF) — Dev : DEBUG.
        sdk.default.setLogLevel(
          __DEV__ ? sdk.LOG_LEVEL.DEBUG : sdk.LOG_LEVEL.ERROR,
        );
        sdk.default.configure({ apiKey: key });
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
   *
   * Retourne le `customerInfo` du compte rattaché, déjà à jour : l'appelant peut
   * l'appliquer sans relecture réseau (`undefined` = SDK non configuré).
   */
  async function loginRevenueCat(
    userId: string,
  ): Promise<CustomerInfo | undefined> {
    const result = await withPurchases((Purchases) => Purchases.logIn(userId));
    return result?.customerInfo;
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
   * La promesse remonte l'échec d'initialisation pour que l'appelant puisse
   * retenter (revue #4).
   */
  function addCustomerInfoListener(
    cb: (info: CustomerInfo) => void,
  ): Promise<void> {
    if (!apiKey) {
      return Promise.resolve();
    }
    return ensureConfigured().then(({ default: Purchases }) => {
      Purchases.addCustomerInfoUpdateListener(cb);
    });
  }

  async function redeemWebPurchaseFromUrl(
    url: string,
  ): Promise<RedemptionResult> {
    if (!deps.supportsWebRedemption) {
      return { outcome: 'ignored' };
    }
    // Sans clé, `withPurchases` renvoie `undefined`, indistinguable d'un « pas
    // un lien de redemption » : une clé web oubliée désactivait la redemption
    // en silence. On tranche donc avant l'appel, avec une trace explicite.
    if (!apiKey) {
      console.warn('[RevenueCat] clé API absente');
      return { outcome: 'unconfigured' };
    }
    const redemption = await withPurchases(async (Purchases) => {
      const parsed = await Purchases.parseAsWebPurchaseRedemption(url);
      return parsed ? Purchases.redeemWebPurchase(parsed) : null;
    });
    // `undefined` = `withPurchases` sans clé (garde ci-dessus, par sécurité).
    if (redemption === undefined) {
      return { outcome: 'unconfigured' };
    }
    // `null` = URL non reconnue comme lien de redemption par le SDK.
    if (redemption === null) {
      return { outcome: 'ignored' };
    }
    // Le `Record` est exhaustif sur l'enum : pas de branche par défaut à écrire.
    return {
      outcome: REDEMPTION_OUTCOME[redemption.result],
      customerInfo:
        redemption.result === 'SUCCESS' ? redemption.customerInfo : undefined,
    };
  }

  return {
    isPurchasesConfigured,
    loginRevenueCat,
    logoutRevenueCat,
    getCustomerInfo,
    restorePurchases,
    addCustomerInfoListener,
    redeemWebPurchaseFromUrl,
  };
}
