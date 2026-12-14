import { createRevenueCat } from './revenuecat.common';

type Calls = string[];

function makeSdk() {
  const calls: Calls = [];
  // Identité simulée du SDK : `logIn`/`logOut` la font réellement évoluer, ce
  // qui permet de vérifier l'ordre des transitions et l'identité appliquée.
  let appUserId = 'user-1';
  const Purchases = {
    setLogLevel: jest.fn(() => calls.push('setLogLevel')),
    configure: jest.fn(() => calls.push('configure')),
    getCustomerInfo: jest.fn(async () => {
      calls.push('getCustomerInfo');
      return { entitlements: { active: {} } };
    }),
    logIn: jest.fn(async (userId: string) => {
      calls.push('logIn');
      appUserId = userId;
      return { customerInfo: { entitlements: { active: {} } } };
    }),
    getAppUserID: jest.fn(async () => appUserId),
    logOut: jest.fn(async () => {
      calls.push('logOut');
      appUserId = '$RCAnonymousID:nouveau';
    }),
    addCustomerInfoUpdateListener: jest.fn(),
    removeCustomerInfoUpdateListener: jest.fn(),
    restorePurchases: jest.fn(async () => {
      calls.push('restorePurchases');
      return { entitlements: { active: {} } };
    }),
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
  restore?: (P: any) => Promise<any>;
}) {
  return createRevenueCat({
    apiKey: deps.apiKey === undefined ? 'pk_test' : deps.apiKey,
    loadSdk: deps.loadSdk,
    restore: deps.restore ?? restoreStub,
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

  it('sérialise logOut puis logIn : le SDK finit sur le nouveau compte', async () => {
    const { calls, Purchases, module } = makeSdk();
    const rc = create({ loadSdk: async () => module });

    // Déconnexion puis connexion rapide : sans file, le logOut pouvait
    // s'appliquer après le logIn et laisser le SDK anonyme.
    await Promise.all([rc.logoutRevenueCat(), rc.loginRevenueCat('u2')]);

    expect(calls.filter((c) => c === 'logOut' || c === 'logIn')).toEqual([
      'logOut',
      'logIn',
    ]);
    await expect(Purchases.getAppUserID()).resolves.toBe('u2');
  });

  it("échoue si le SDK n'a pas appliqué l'identité du logIn", async () => {
    const { Purchases, module } = makeSdk();
    // Le SDK répond sans changer d'identifiant : l'app ne doit pas publier
    // « rattaché » et laisser partir un achat anonyme.
    Purchases.logIn.mockImplementationOnce(async () => ({
      customerInfo: { entitlements: { active: {} } },
    }));
    const rc = create({ loadSdk: async () => module });

    await expect(rc.loginRevenueCat('u2')).rejects.toThrow(
      'identité non appliquée',
    );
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
});
