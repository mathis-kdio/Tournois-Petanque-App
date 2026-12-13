import { act, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import * as premiumStore from './premiumStore';
import { revenueCat } from './revenuecat';
import type { SessionLinkState } from './sessionLink';
import { useWebPurchaseRedemption } from './useWebPurchaseRedemption';

/**
 * La garde anti-double redemption (`attemptedUrl`) est un drapeau module-level,
 * non réinitialisable sans recharger le registre de modules — ce qui donnerait
 * une seconde instance de React et casserait le rendu. Chaque test utilise donc
 * une URL de retour qui lui est propre : la garde, indexée sur l'URL tentée, ne
 * peut jamais bloquer le test suivant.
 */

/** Miroir de RETRY_DELAY_MS (constante privée du hook). */
const RETRY_DELAY_MS = 5_000;

/** Dernier listener publié par `subscribeSessionLink` (piloté par le test). */
let mockSessionListener: ((state: SessionLinkState) => void) | null = null;
const mockUnsubscribe = jest.fn();

jest.mock('./sessionLink', () => ({
  subscribeSessionLink: (listener: (state: SessionLinkState) => void) => {
    mockSessionListener = listener;
    return mockUnsubscribe;
  },
}));

jest.mock('./revenuecat', () => ({
  revenueCat: {
    isPurchasesConfigured: jest.fn(),
    redeemWebPurchaseFromUrl: jest.fn(),
  },
}));

jest.mock('./premiumStore', () => ({
  applyCustomerInfo: jest.fn(),
  getEpoch: jest.fn(),
  refreshPremium: jest.fn(),
}));

const redeem = revenueCat.redeemWebPurchaseFromUrl as jest.Mock;
const isPurchasesConfigured = revenueCat.isPurchasesConfigured as jest.Mock;
const applyCustomerInfo = premiumStore.applyCustomerInfo as jest.Mock;
const getEpoch = premiumStore.getEpoch as jest.Mock;
const refreshPremium = premiumStore.refreshPremium as jest.Mock;

/** `window` n'existe pas dans l'environnement de test (node) : on le simule. */
const historyReplaceState = jest.fn();
const fakeWindow = {
  location: { href: '' },
  history: { replaceState: historyReplaceState },
};

/** Publie l'état « SDK rattaché au compte » et laisse la redemption se dérouler. */
async function link(userId = 'user-1') {
  await act(async () => {
    mockSessionListener?.({ status: 'linked', userId });
  });
}

let warn: jest.SpyInstance;
const originalPlatform = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  mockSessionListener = null;
  (globalThis as Record<string, unknown>).window = fakeWindow;
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

  // Implémentations par défaut : clearAllMocks() n'efface que les appels.
  isPurchasesConfigured.mockReturnValue(true);
  applyCustomerInfo.mockReturnValue(true);
  getEpoch.mockReturnValue(7);
  refreshPremium.mockResolvedValue(undefined);
  redeem.mockResolvedValue({ outcome: 'ignored' });
  Platform.OS = 'web';
});

afterEach(() => {
  warn.mockRestore();
  jest.useRealTimers();
  delete (globalThis as Record<string, unknown>).window;
});

afterAll(() => {
  Platform.OS = originalPlatform;
});

describe('useWebPurchaseRedemption', () => {
  it("outcome 'ignored' : rien n'est appliqué, l'URL est intacte et l'URL suivante reste tentable", async () => {
    redeem.mockResolvedValue({ outcome: 'ignored' });
    fakeWindow.location.href = 'https://app.exemple/accueil';

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    // Le SDK n'a rien redeemé (parse → null côté SDK) : aucun effet de bord.
    expect(redeem).toHaveBeenCalledTimes(1);
    expect(redeem).toHaveBeenCalledWith('https://app.exemple/accueil');
    expect(applyCustomerInfo).not.toHaveBeenCalled();
    expect(historyReplaceState).not.toHaveBeenCalled();

    // Régression P10 : la garde module-level est indexée sur l'URL tentée, une
    // autre URL de retour (nouveau montage) n'est donc pas bloquée.
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=autre';
    redeem.mockResolvedValue({ outcome: 'redeemed', customerInfo: {} });

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    expect(redeem).toHaveBeenCalledTimes(2);
    expect(redeem).toHaveBeenLastCalledWith(
      'https://app.exemple/paywall?redemption_token=autre',
    );
  });

  it("outcome 'unconfigured' : URL intacte, aucun statut appliqué", async () => {
    redeem.mockResolvedValue({ outcome: 'unconfigured' });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=unconfigured';

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    expect(redeem).toHaveBeenCalledTimes(1);
    expect(applyCustomerInfo).not.toHaveBeenCalled();
    expect(historyReplaceState).not.toHaveBeenCalled();
  });

  it("outcome 'redeemed' : applique le customerInfo et retire le jeton de l'URL", async () => {
    const customerInfo = { entitlements: { active: { premium: {} } } };
    redeem.mockResolvedValue({ outcome: 'redeemed', customerInfo });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=abc123&lang=fr#section';

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    // Époque capturée avant l'appel : le statut reçu ne peut pas écraser celui
    // d'un compte qui aurait changé entre-temps.
    expect(getEpoch).toHaveBeenCalled();
    expect(applyCustomerInfo).toHaveBeenCalledWith(customerInfo, 7);
    // URL nettoyée, les autres paramètres et le hash conservés.
    expect(historyReplaceState).toHaveBeenCalledWith(
      {},
      '',
      '/paywall?lang=fr#section',
    );
    expect(refreshPremium).not.toHaveBeenCalled();
  });

  it("'redeemed' refusé par la garde d'époque : relecture réseau au lieu d'écraser", async () => {
    applyCustomerInfo.mockReturnValue(false);
    redeem.mockResolvedValue({ outcome: 'redeemed', customerInfo: {} });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=epoch-guard';

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    expect(applyCustomerInfo).toHaveBeenCalledTimes(1);
    expect(refreshPremium).toHaveBeenCalledTimes(1);
  });

  it.each(['expired', 'failed'] as const)(
    "outcome '%s' : jeton retiré de l'URL, aucune erreur affichée",
    async (outcome) => {
      redeem.mockResolvedValue({ outcome });
      fakeWindow.location.href = `https://app.exemple/paywall?redemption_token=${outcome}`;

      const { result } = await renderHook(() => useWebPurchaseRedemption());
      await link();

      expect(redeem).toHaveBeenCalledTimes(1);
      expect(historyReplaceState).toHaveBeenCalledWith({}, '', '/paywall');
      expect(result.current.redemptionError).toBeNull();
    },
  );

  it("outcome 'belongs-to-other-user' : jeton conservé et erreur exposée", async () => {
    redeem.mockResolvedValue({ outcome: 'belongs-to-other-user' });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=other-user';

    const { result } = await renderHook(() => useWebPurchaseRedemption());
    await link();

    // Le jeton reste valable pour le bon compte : on ne le consomme pas.
    expect(historyReplaceState).not.toHaveBeenCalled();
    expect(applyCustomerInfo).not.toHaveBeenCalled();
    expect(result.current.redemptionError).toBe(
      'redemption_erreur_autre_compte',
    );
  });

  it("outcome 'retryable' : URL conservée, timer reprogrammé et essais bornés", async () => {
    jest.useFakeTimers();
    redeem.mockResolvedValue({ outcome: 'retryable' });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=transitoire';

    await renderHook(() => useWebPurchaseRedemption());
    await link();

    expect(redeem).toHaveBeenCalledTimes(1);
    expect(historyReplaceState).not.toHaveBeenCalled();

    // Chaque échec transitoire reprogramme un essai (la garde est rouverte).
    await act(async () => {
      jest.advanceTimersByTime(RETRY_DELAY_MS);
    });
    expect(redeem).toHaveBeenCalledTimes(2);

    // Plafond : 3 nouveaux essais au maximum, soit 4 appels au total.
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        jest.advanceTimersByTime(RETRY_DELAY_MS);
      });
    }
    expect(redeem).toHaveBeenCalledTimes(4);

    // Plus aucun timer au-delà du plafond : la même URL n'est plus rejouée.
    await act(async () => {
      jest.advanceTimersByTime(RETRY_DELAY_MS * 10);
    });
    expect(redeem).toHaveBeenCalledTimes(4);
    expect(historyReplaceState).not.toHaveBeenCalled();
  });

  it('démontage : le timer est annulé et l’abonnement sessionLink défait', async () => {
    jest.useFakeTimers();
    redeem.mockResolvedValue({ outcome: 'retryable' });
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=unmount';

    const { unmount } = await renderHook(() => useWebPurchaseRedemption());
    await link();
    expect(redeem).toHaveBeenCalledTimes(1);

    await unmount();

    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    // Le timer du nouvel essai a été annulé : plus aucun appel au SDK.
    await act(async () => {
      jest.advanceTimersByTime(RETRY_DELAY_MS * 10);
    });
    expect(redeem).toHaveBeenCalledTimes(1);
  });

  it('natif : aucun abonnement, aucun appel au SDK', async () => {
    Platform.OS = 'ios';
    fakeWindow.location.href =
      'https://app.exemple/paywall?redemption_token=natif';

    await renderHook(() => useWebPurchaseRedemption());

    expect(mockSessionListener).toBeNull();
    expect(mockUnsubscribe).not.toHaveBeenCalled();
    expect(redeem).not.toHaveBeenCalled();
  });
});
