/* eslint-disable @typescript-eslint/no-require-imports -- require() volontaire :
   il faut recharger les modules (jest.resetModules) pour repartir d'un état
   premium vierge entre les tests. */
jest.mock('./revenuecat', () => ({
  isPurchasesConfigured: () => true,
  getCustomerInfo: jest.fn(),
  addCustomerInfoListener: jest.fn(() => () => {}),
  PREMIUM_ENTITLEMENT_ID: 'premium',
}));

type Store = typeof import('./premiumStore');
type RevenueCat = typeof import('./revenuecat');

function load(): { store: Store; rc: RevenueCat & Record<string, any> } {
  jest.resetModules();
  const rc = require('./revenuecat');
  const store = require('./premiumStore');
  return { store, rc };
}

const activeInfo = {
  entitlements: { active: { premium: { identifier: 'premium' } } },
};
const inactiveInfo = { entitlements: { active: {} } };

describe('premiumStore', () => {
  it("passe premium à true quand l'entitlement est actif", async () => {
    const { store, rc } = load();
    (rc.getCustomerInfo as jest.Mock).mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);
  });

  it("repasse premium à false quand l'entitlement n'est plus actif", async () => {
    const { store, rc } = load();
    (rc.getCustomerInfo as jest.Mock).mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);

    (rc.getCustomerInfo as jest.Mock).mockResolvedValue(inactiveInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(false);
  });

  it('conserve le premium sur une erreur transitoire (hors ligne, 5xx)', async () => {
    const { store, rc } = load();
    (rc.getCustomerInfo as jest.Mock).mockResolvedValue(activeInfo);
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true);

    (rc.getCustomerInfo as jest.Mock).mockRejectedValue(new Error('offline'));
    await store.refreshPremium();
    expect(store.getIsPremium()).toBe(true); // état conservé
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
    (rc.getCustomerInfo as jest.Mock).mockResolvedValue(inactiveInfo);
    store.initPremiumListener();
    const cb = (rc.addCustomerInfoListener as jest.Mock).mock.calls[0][0];
    cb(activeInfo);
    expect(store.getIsPremium()).toBe(true);
    cb(inactiveInfo);
    expect(store.getIsPremium()).toBe(false);
  });
});
