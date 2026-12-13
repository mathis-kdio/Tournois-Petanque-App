/* eslint-disable @typescript-eslint/no-require-imports -- require() volontaire :
   il faut recharger les modules (jest.resetModules) pour repartir d'un état
   premium vierge entre les tests. */
jest.mock('./revenuecat', () => ({
  revenueCat: {
    isPurchasesConfigured: () => true,
    getCustomerInfo: jest.fn(),
    restorePurchases: jest.fn(),
    addCustomerInfoListener: jest.fn(async () => {}),
  },
}));

type Store = typeof import('./premiumStore');

interface RevenueCatMock {
  getCustomerInfo: jest.Mock;
  restorePurchases: jest.Mock;
  addCustomerInfoListener: jest.Mock;
}

function load(): { store: Store; rc: RevenueCatMock } {
  jest.resetModules();
  const { revenueCat } = require('./revenuecat');
  const store: Store = require('./premiumStore');
  return { store, rc: revenueCat as RevenueCatMock };
}

const activeInfo = {
  entitlements: { active: { premium: { identifier: 'premium' } } },
} as any;
const inactiveInfo = { entitlements: { active: {} } } as any;

describe('premiumStore', () => {
  it("passe premium à true quand l'entitlement est actif", async () => {
    const { store, rc } = load();
    rc.getCustomerInfo.mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);
  });

  it("repasse premium à false quand l'entitlement n'est plus actif", async () => {
    const { store, rc } = load();
    rc.getCustomerInfo.mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);

    rc.getCustomerInfo.mockResolvedValue(inactiveInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(false);
  });

  it('conserve le premium sur une erreur transitoire (hors ligne, 5xx)', async () => {
    const { store, rc } = load();
    rc.getCustomerInfo.mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);

    rc.getCustomerInfo.mockRejectedValue(new Error('offline'));
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true); // état conservé
  });

  it('applique un customerInfo déjà en main sans relire le SDK', () => {
    const { store, rc } = load();

    expect(store.applyCustomerInfo(activeInfo)).toBe(true);
    expect(store.getIsPremium()).toBe(true);
    expect(rc.getCustomerInfo).not.toHaveBeenCalled();

    expect(store.applyCustomerInfo(inactiveInfo)).toBe(false);
    expect(store.getIsPremium()).toBe(false);
  });

  it('restoreAndApply applique le customerInfo restauré', async () => {
    const { store, rc } = load();
    rc.restorePurchases.mockResolvedValue(activeInfo);

    await expect(store.restoreAndApply()).resolves.toBe(true);
    expect(store.getIsPremium()).toBe(true);
  });

  it('restoreAndApply sans clé API renvoie false sans toucher au premium', async () => {
    const { store, rc } = load();
    rc.restorePurchases.mockResolvedValue(undefined);

    await expect(store.restoreAndApply()).resolves.toBe(false);
    expect(store.getIsPremium()).toBe(false);
  });

  it("n'abonne le listener qu'une seule fois (StrictMode / Fast Refresh)", () => {
    const { store, rc } = load();
    store.initPremiumListener();
    store.initPremiumListener();
    store.initPremiumListener();
    expect(rc.addCustomerInfoListener).toHaveBeenCalledTimes(1);
  });

  it("ne lit pas le statut à l'initialisation (aucun compte connu)", () => {
    // Sans session, le SDK est anonyme : une lecture ne pourrait rien accorder
    // (docs/plan-revenuecat.md § 0). Le statut arrive avec le logIn.
    const { store, rc } = load();
    store.initPremiumListener();
    expect(rc.getCustomerInfo).not.toHaveBeenCalled();
  });

  it("réessaie d'abonner le listener après un échec d'initialisation", async () => {
    const { store, rc } = load();
    rc.addCustomerInfoListener.mockRejectedValueOnce(new Error('load failed'));

    store.initPremiumListener();
    // Laisse le `.catch` relâcher le drapeau.
    await Promise.resolve();
    await Promise.resolve();

    store.initPremiumListener();
    expect(rc.addCustomerInfoListener).toHaveBeenCalledTimes(2);
  });

  it('le listener met à jour le statut premium', async () => {
    const { store, rc } = load();
    rc.getCustomerInfo.mockResolvedValue(inactiveInfo);
    store.initPremiumListener();
    const cb = rc.addCustomerInfoListener.mock.calls[0][0];
    cb(activeInfo);
    expect(store.getIsPremium()).toBe(true);
    cb(inactiveInfo);
    expect(store.getIsPremium()).toBe(false);
  });

  it("resetPremium oublie le compte précédent au changement d'identité", () => {
    const { store } = load();
    store.applyCustomerInfo(activeInfo);
    expect(store.getIsPremium()).toBe(true);

    store.resetPremium();
    expect(store.getIsPremium()).toBe(false);
  });

  it('ignore une lecture commencée avant un changement de compte', async () => {
    const { store, rc } = load();
    let resolvePrevious: (info: unknown) => void = () => {};
    rc.getCustomerInfo.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePrevious = resolve;
        }),
    );

    const previousRead = store.refreshPremium();
    store.resetPremium(); // changement d'identité

    rc.getCustomerInfo.mockResolvedValue(activeInfo);
    await store.refreshPremium(); // lecture du compte courant

    resolvePrevious(inactiveInfo); // la lecture du compte précédent arrive après
    await previousRead;

    expect(store.getIsPremium()).toBe(true);
  });

  it("ne déduplique pas la lecture du nouveau compte avec l'ancienne", async () => {
    const { store, rc } = load();
    rc.getCustomerInfo.mockResolvedValue(inactiveInfo);

    const previousRead = store.refreshPremium();
    store.resetPremium();
    await store.refreshPremium();

    expect(rc.getCustomerInfo).toHaveBeenCalledTimes(2);
    await previousRead;
  });

  it('applique directement le customerInfo renvoyé par logIn', () => {
    const { store, rc } = load();

    store.resetPremium();
    expect(store.applyLoginCustomerInfo(activeInfo)).toBe(true);
    expect(store.getIsPremium()).toBe(true);
    expect(rc.getCustomerInfo).not.toHaveBeenCalled();
  });

  it("n'écrit pas un customerInfo obtenu sous une époque antérieure", () => {
    const { store } = load();
    const staleEpoch = store.getEpoch();

    store.resetPremium(); // changement d'identité : l'époque avance
    store.applyCustomerInfo(activeInfo); // compte courant : premium
    expect(store.getIsPremium()).toBe(true);

    // La valeur périmée perd, et l'appelant reçoit le premium courant.
    expect(store.applyCustomerInfo(inactiveInfo, staleEpoch)).toBe(true);
    expect(store.getIsPremium()).toBe(true);
  });

  it('ignore une restauration démarrée sous une époque antérieure', async () => {
    const { store, rc } = load();
    let resolveRestore: (info: unknown) => void = () => {};
    rc.restorePurchases.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRestore = resolve;
        }),
    );

    const restore = store.restoreAndApply();
    store.resetPremium(); // autre compte pendant la restauration

    // Le compte précédent était premium : la réponse ne doit pas le propager.
    resolveRestore(activeInfo);

    await expect(restore).resolves.toBe(false);
    expect(store.getIsPremium()).toBe(false);
  });
});
