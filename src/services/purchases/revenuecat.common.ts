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
}

/**
 * Logique RevenueCat commune aux plateformes. Les différences (clé API, façon
 * de charger le SDK, stratégie de restore) sont injectées via `deps` par
 * revenuecat.ts (web) et revenuecat.native.ts (natif).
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
   * File des transitions d'identité du SDK (`logIn` / `logOut`).
   *
   * Le SDK n'est pas réentrant sur ces mutations : sans file, un `logOut`
   * demandé par une déconnexion pouvait s'appliquer après le `logIn` du compte
   * suivant, laissant le SDK anonyme alors que l'app avait publié « rattaché »
   * — l'achat partait alors sur un identifiant que le webhook ignore.
   * Les lectures (`getCustomerInfo`, restore) passent aussi par la file : elles
   * ne doivent pas observer l'identité d'avant une transition en attente.
   */
  let identityQueue: Promise<unknown> = Promise.resolve();

  function enqueueIdentity<T>(task: () => Promise<T>): Promise<T> {
    const run = identityQueue.then(task, task);
    // La file ne reste jamais rejetée : l'erreur est rendue à l'appelant et la
    // transition suivante doit pouvoir s'exécuter.
    identityQueue = run.catch(() => undefined);
    return run;
  }

  /** Vérifie l'identité réellement appliquée par le SDK avant de conclure. */
  async function assertAppUserId(
    Purchases: PurchasesStatic,
    expected: string,
  ): Promise<void> {
    const actual = await Purchases.getAppUserID();
    if (actual !== expected) {
      throw new Error(
        `[RevenueCat] identité non appliquée (${actual} ≠ ${expected})`,
      );
    }
  }

  /**
   * Rattache le SDK au compte connecté. Tout achat doit suivre ce `logIn` :
   * l'`app_user_id` doit être l'uuid Supabase pour que le webhook écrive
   * `profiles.is_premium` (docs/plan-revenuecat.md § 0).
   *
   * Retourne le `customerInfo` du compte rattaché, déjà à jour : l'appelant peut
   * l'appliquer sans relecture réseau (`undefined` = SDK non configuré).
   */
  function loginRevenueCat(userId: string): Promise<CustomerInfo | undefined> {
    return enqueueIdentity(async () => {
      const result = await withPurchases(async (Purchases) => {
        const logged = await Purchases.logIn(userId);
        await assertAppUserId(Purchases, userId);
        return logged;
      });
      return result?.customerInfo;
    });
  }

  function logoutRevenueCat(): Promise<void> {
    return enqueueIdentity(async () => {
      await withPurchases(async (Purchases) => {
        const currentId = await Purchases.getAppUserID();
        if (currentId.startsWith('$RCAnonymousID')) {
          return;
        }
        await Purchases.logOut();
        const after = await Purchases.getAppUserID();
        if (!after.startsWith('$RCAnonymousID')) {
          throw new Error('[RevenueCat] déconnexion non appliquée');
        }
      });
    });
  }

  function getCustomerInfo(): Promise<CustomerInfo | undefined> {
    return identityQueue.then(() =>
      withPurchases((Purchases) => Purchases.getCustomerInfo()),
    );
  }

  function restorePurchases(): Promise<CustomerInfo | undefined> {
    return identityQueue.then(() =>
      withPurchases((Purchases) => deps.restore(Purchases)),
    );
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

  return {
    isPurchasesConfigured,
    loginRevenueCat,
    logoutRevenueCat,
    getCustomerInfo,
    restorePurchases,
    addCustomerInfoListener,
  };
}
