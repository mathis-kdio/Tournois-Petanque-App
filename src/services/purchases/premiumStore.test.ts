/* eslint-disable @typescript-eslint/no-require-imports -- require() volontaire :
   il faut recharger les modules (jest.resetModules) pour repartir d'un état
   premium vierge entre les tests. */
jest.mock('./revenuecat', () => ({
  PREMIUM_ENTITLEMENT_ID: 'premium',
  revenueCat: {
    isPurchasesConfigured: () => true,
    getCustomerInfo: jest.fn(),
    addCustomerInfoListener: jest.fn(() => () => {}),
  },
}));

type Store = typeof import('./premiumStore');

interface RevenueCatMock {
  getCustomerInfo: jest.Mock;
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

    store.applyCustomerInfo(activeInfo);

    expect(store.getIsPremium()).toBe(true);
    expect(rc.getCustomerInfo).not.toHaveBeenCalled();

    store.applyCustomerInfo(inactiveInfo);
    expect(store.getIsPremium()).toBe(false);
  });

  it("n'abonne le listener qu'une seule fois (StrictMode / Fast Refresh)", () => {
    const { store, rc } = load();
    store.initPremiumListener();
    store.initPremiumListener();
    store.initPremiumListener();
    expect(rc.addCustomerInfoListener).toHaveBeenCalledTimes(1);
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
});
