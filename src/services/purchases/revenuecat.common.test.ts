import { createRevenueCat } from './revenuecat.common';

type Calls = string[];

function makeSdk() {
  const calls: Calls = [];
  const Purchases = {
    setLogLevel: jest.fn(() => calls.push('setLogLevel')),
    configure: jest.fn(() => calls.push('configure')),
    getCustomerInfo: jest.fn(async () => {
      calls.push('getCustomerInfo');
      return { entitlements: { active: {} } };
    }),
    logIn: jest.fn(async () => {
      calls.push('logIn');
      return { customerInfo: { entitlements: { active: {} } } };
    }),
    getAppUserID: jest.fn(async () => 'user-1'),
    logOut: jest.fn(async () => {
      calls.push('logOut');
    }),
    addCustomerInfoUpdateListener: jest.fn(),
    removeCustomerInfoUpdateListener: jest.fn(),
    restorePurchases: jest.fn(async () => {
      calls.push('restorePurchases');
      return { entitlements: { active: {} } };
    }),
    parseAsWebPurchaseRedemption: jest.fn(async () => null),
    redeemWebPurchase: jest.fn(async () => ({ result: 'SUCCESS' })),
  };
  const module = {
    default: Purchases as any,
    LOG_LEVEL: { DEBUG: 'DEBUG', ERROR: 'ERROR' } as any,
  };
  return { calls, Purchases, module };
}

const restoreStub = (P: any) => P.getCustomerInfo();

function create(deps: {
  apiKey?: string | undefined;
  loadSdk: () => Promise<any>;
  supportsWebRedemption?: boolean;
  restore?: (P: any) => Promise<any>;
}) {
  return createRevenueCat({
    apiKey: deps.apiKey === undefined ? 'pk_test' : deps.apiKey,
    loadSdk: deps.loadSdk,
    restore: deps.restore ?? restoreStub,
    supportsWebRedemption: deps.supportsWebRedemption ?? false,
  });
}

describe('createRevenueCat', () => {
  it('configure le SDK avant tout appel (pas de course au démarrage)', async () => {
    const { calls, module } = makeSdk();
    const rc = create({ loadSdk: async () => module });
    await rc.getCustomerInfo();
    expect(calls).toEqual(['setLogLevel', 'configure', 'getCustomerInfo']);
  });

  it('renvoie le customerInfo du compte rattaché par logIn', async () => {
    const { module, Purchases } = makeSdk();
    const rc = create({ loadSdk: async () => module });

    await expect(rc.loginRevenueCat('u1')).resolves.toEqual({
      entitlements: { active: {} },
    });
    expect(Purchases.logIn).toHaveBeenCalledWith('u1');
  });

  it("n'appelle jamais le SDK quand la clé API manque", async () => {
    const { calls, module } = makeSdk();
    const loadSdk = jest.fn(async () => module);
    const rc = create({ apiKey: '', loadSdk });
    await expect(rc.getCustomerInfo()).resolves.toBeUndefined();
    await expect(rc.restorePurchases()).resolves.toBeUndefined();
    await expect(rc.loginRevenueCat('u1')).resolves.toBeUndefined();
    expect(loadSdk).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("signale une clé API absente au lieu d'ignorer la redemption", async () => {
    const { calls, Purchases, module } = makeSdk();
    const loadSdk = jest.fn(async () => module);
    const rc = create({ apiKey: '', loadSdk, supportsWebRedemption: true });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // Une clé web oubliée ne doit pas ressembler à « pas un lien de redemption ».
    await expect(
      rc.redeemWebPurchaseFromUrl('https://app.test/?redemption_token=abc'),
    ).resolves.toEqual({ outcome: 'unconfigured' });

    expect(warn).toHaveBeenCalledWith('[RevenueCat] clé API absente');
    expect(Purchases.parseAsWebPurchaseRedemption).not.toHaveBeenCalled();
    expect(loadSdk).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    warn.mockRestore();
  });

  it("n'initialise qu'une seule fois, même avec des appels concurrents", async () => {
    const { calls, module } = makeSdk();
    const loadSdk = jest.fn(async () => module);
    const rc = create({ loadSdk });
    await Promise.all([
      rc.getCustomerInfo(),
      rc.restorePurchases(),
      rc.loginRevenueCat('u1'),
      rc.logoutRevenueCat(),
    ]);
    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c === 'configure')).toHaveLength(1);
  });

  it("retente l'initialisation après un échec", async () => {
    const { calls, module } = makeSdk();
    let attempt = 0;
    const loadSdk = jest.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('boom');
      }
      return module;
    });
    const rc = create({ loadSdk });
    await expect(rc.getCustomerInfo()).rejects.toThrow('boom');
    await expect(rc.getCustomerInfo()).resolves.toBeDefined();
    expect(calls.filter((c) => c === 'configure')).toHaveLength(1);
  });

  it("addCustomerInfoListener remonte l'échec d'init à l'appelant", async () => {
    const rc = create({
      loadSdk: async () => {
        throw new Error('network');
      },
    });
    // Le rejet est rendu à l'appelant, qui décide de retenter (revue #4).
    await expect(rc.addCustomerInfoListener(() => {})).rejects.toThrow(
      'network',
    );
  });

  it('abonne le listener une fois le SDK configuré', async () => {
    const { Purchases, module } = makeSdk();
    const rc = create({ loadSdk: async () => module });
    const cb = jest.fn();
    // Force l'init : `addCustomerInfoListener` n'a alors qu'un maillon à résoudre.
    await rc.getCustomerInfo();

    rc.addCustomerInfoListener(cb);
    await Promise.resolve();
    await Promise.resolve();

    expect(Purchases.addCustomerInfoUpdateListener).toHaveBeenCalledWith(cb);
  });

  it('utilise la stratégie de restore injectée', async () => {
    const { Purchases, module } = makeSdk();
    const rc = create({
      loadSdk: async () => module,
      restore: (P) => P.restorePurchases(),
    });
    await rc.restorePurchases();
    expect(Purchases.restorePurchases).toHaveBeenCalledTimes(1);
  });

  it('pas de redemption web quand la plateforme ne la supporte pas', async () => {
    const { Purchases, module } = makeSdk();
    const rc = create({
      loadSdk: async () => module,
      supportsWebRedemption: false,
    });
    await expect(rc.redeemWebPurchaseFromUrl('https://x')).resolves.toEqual({
      outcome: 'ignored',
    });
    expect(Purchases.parseAsWebPurchaseRedemption).not.toHaveBeenCalled();
  });

  it("ignore une URL qui n'est pas un lien de redemption", async () => {
    const { Purchases, module } = makeSdk();
    const rc = create({
      loadSdk: async () => module,
      supportsWebRedemption: true,
    });
    await expect(rc.redeemWebPurchaseFromUrl('https://x')).resolves.toEqual({
      outcome: 'ignored',
    });
    expect(Purchases.parseAsWebPurchaseRedemption).toHaveBeenCalledTimes(1);
    expect(Purchases.redeemWebPurchase).not.toHaveBeenCalled();
  });

  it('délègue la redemption web au SDK quand supportée', async () => {
    const { Purchases, module } = makeSdk();
    (Purchases.parseAsWebPurchaseRedemption as jest.Mock).mockResolvedValue({
      redemptionLink: 'https://x',
    });
    const customerInfo = { entitlements: { active: { premium: {} } } };
    (Purchases.redeemWebPurchase as jest.Mock).mockResolvedValue({
      result: 'SUCCESS',
      customerInfo,
    });
    const rc = create({
      loadSdk: async () => module,
      supportsWebRedemption: true,
    });
    // Le customerInfo du SDK est propagé pour être appliqué sans relecture.
    await expect(rc.redeemWebPurchaseFromUrl('https://x')).resolves.toEqual({
      outcome: 'redeemed',
      customerInfo,
    });
    expect(Purchases.redeemWebPurchase).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ERROR', 'retryable'],
    ['EXPIRED', 'expired'],
    ['INVALID_TOKEN', 'failed'],
    ['PURCHASE_BELONGS_TO_OTHER_USER', 'belongs-to-other-user'],
  ])('classe le résultat %s en « %s »', async (result, expected) => {
    const { Purchases, module } = makeSdk();
    (Purchases.parseAsWebPurchaseRedemption as jest.Mock).mockResolvedValue({
      redemptionLink: 'https://x',
    });
    (Purchases.redeemWebPurchase as jest.Mock).mockResolvedValue({ result });
    const rc = create({
      loadSdk: async () => module,
      supportsWebRedemption: true,
    });
    await expect(rc.redeemWebPurchaseFromUrl('https://x')).resolves.toEqual({
      outcome: expected,
      customerInfo: undefined,
    });
  });
});
