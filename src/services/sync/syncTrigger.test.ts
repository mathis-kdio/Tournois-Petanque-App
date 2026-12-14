import { act, renderHook } from '@testing-library/react-native';

import { onSyncWrite } from '@/db/sync/writeBus';
import { canRunSync } from '@/services/purchases/premiumGate';
import { applyServerPremium } from '@/services/purchases/premiumStore';
import { prepareLoginSync } from '@/services/sync/syncAccount';
import {
  isServerPremiumActive,
  push,
  syncCycle,
  updateClockOffset,
} from '@/services/sync/syncEngine';
import NetInfo from '@react-native-community/netinfo';

import { useSyncTrigger } from './syncTrigger';

/**
 * Déclencheurs de synchro : ce qui est vérifié ici, c'est la mécanique du hook
 * (mémoïsation du plan de login, gate premium, réinitialisation au changement de
 * compte, réalignement du premium), pas le moteur de synchro lui-même — tous ses
 * modules sont donc mockés.
 */

let mockUserId: string | null = 'user-1';
let mockIsPremium = false;

jest.mock('@/components/supabase/SessionProvider', () => ({
  useAuth: () => ({ user: mockUserId ? { id: mockUserId } : null }),
}));

jest.mock('@/db/sync/writeBus', () => ({
  onSyncWrite: jest.fn(() => () => {}),
}));

jest.mock('@/services/purchases/premiumGate', () => ({
  canRunSync: jest.fn(),
}));

jest.mock('@/services/purchases/premiumStore', () => ({
  applyServerPremium: jest.fn(),
  usePremiumState: () => ({ isPremium: mockIsPremium, isLoading: false }),
}));

jest.mock('@/services/sync/syncAccount', () => ({
  adoptMerge: jest.fn(),
  adoptReplace: jest.fn(),
  forceLogoutAndPurge: jest.fn(),
  prepareLoginSync: jest.fn(),
}));

jest.mock('@/services/sync/syncEngine', () => ({
  isServerPremiumActive: jest.fn(),
  isSyncRunning: jest.fn(),
  push: jest.fn(),
  syncCycle: jest.fn(),
  updateClockOffset: jest.fn(),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => () => {}),
    fetch: jest.fn(),
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// Composants d'UI de la synchro (gluestack + i18n) : hors sujet ici.
jest.mock('@/services/sync/components/AccountDeletedDialog', () => ({
  AccountDeletedDialog: () => null,
}));
jest.mock('@/services/sync/components/AdoptionDialog', () => ({
  AdoptionDialog: () => null,
}));
jest.mock('@/services/sync/components/RecoveringOverlay', () => ({
  RecoveringOverlay: () => null,
}));
jest.mock('@/services/sync/components/ServerPremiumRefusedToast', () => ({
  ServerPremiumRefusedToast: () => null,
}));

const prepareLoginSyncMock = prepareLoginSync as jest.Mock;
const syncCycleMock = syncCycle as jest.Mock;
const pushMock = push as jest.Mock;
const canRunSyncMock = canRunSync as jest.Mock;
const updateClockOffsetMock = updateClockOffset as jest.Mock;
const applyServerPremiumMock = applyServerPremium as jest.Mock;
const isServerPremiumActiveMock = isServerPremiumActive as jest.Mock;
const onSyncWriteMock = onSyncWrite as jest.Mock;
const netInfoFetchMock = NetInfo.fetch as jest.Mock;

/** Plan de login « rien à adopter ». */
const IDLE_PLAN = {
  isNewLogin: false,
  unsyncedCount: 0,
  remoteHasData: false,
  needsChoice: false,
};

/** Cycle de sync réussi, sans refus serveur. */
const CLEAN_CYCLE = {
  pushed: 0,
  pulled: 0,
  errors: [],
  accountDeleted: false,
  premiumRequired: false,
};

/** Laisse les IIFE async des effets (plan de login, cycle) se résoudre. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

let log: jest.SpyInstance;
let warn: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 'user-1';
  mockIsPremium = false;
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

  // Implémentations par défaut : clearAllMocks() n'efface que les appels.
  prepareLoginSyncMock.mockResolvedValue(IDLE_PLAN);
  syncCycleMock.mockResolvedValue(CLEAN_CYCLE);
  pushMock.mockResolvedValue({ pushed: 0, errors: [] });
  canRunSyncMock.mockImplementation(async () => mockIsPremium);
  updateClockOffsetMock.mockResolvedValue(undefined);
  applyServerPremiumMock.mockReturnValue(undefined);
  isServerPremiumActiveMock.mockResolvedValue(undefined);
  netInfoFetchMock.mockResolvedValue({
    isConnected: true,
    isInternetReachable: true,
  });
});

afterEach(() => {
  log.mockRestore();
  warn.mockRestore();
  jest.useRealTimers();
});

async function mountTrigger() {
  const utils = await renderHook(() => useSyncTrigger(), {
    initialProps: undefined,
  });
  await flush();
  return utils;
}

describe('useSyncTrigger', () => {
  it("mémoïse le plan de login : prepareLoginSync n'est joué qu'une fois quand isPremium passe à true (P6)", async () => {
    // Au démarrage isPremium vaut false, puis le statut arrive : l'effet est
    // rejoué. prepareLoginSync n'est pas idempotent (il consomme l'état
    // « nouvel appareil »), le plan doit donc être réutilisé.
    prepareLoginSyncMock.mockResolvedValue({
      ...IDLE_PLAN,
      isNewLogin: true,
      remoteHasData: true,
    });

    const { rerender } = await mountTrigger();

    expect(prepareLoginSyncMock).toHaveBeenCalledTimes(1);
    expect(prepareLoginSyncMock).toHaveBeenCalledWith('user-1');
    // Non premium : l'adoption a lieu (purge du compte précédent), pas le cycle.
    expect(syncCycleMock).not.toHaveBeenCalled();

    mockIsPremium = true;
    await rerender(undefined);
    await flush();

    expect(prepareLoginSyncMock).toHaveBeenCalledTimes(1);
    expect(syncCycleMock).toHaveBeenCalledTimes(1);
    expect(syncCycleMock.mock.calls[0][0].userId).toBe('user-1');
  });

  it("sans premium : l'adoption est faite mais aucun cycle n'est lancé", async () => {
    await mountTrigger();

    expect(prepareLoginSyncMock).toHaveBeenCalledTimes(1);
    expect(syncCycleMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(updateClockOffsetMock).not.toHaveBeenCalled();
  });

  it('changement de compte : le dialogue d’adoption est désarmé et le plan recalculé (P8)', async () => {
    mockIsPremium = true;
    prepareLoginSyncMock.mockResolvedValue({
      ...IDLE_PLAN,
      isNewLogin: true,
      needsChoice: true,
    });

    const { result, rerender } = await mountTrigger();

    expect(result.current.adoptionPrompt).toMatchObject({ userId: 'user-1' });
    // Prompt armé → tous les cycles automatiques sont suspendus.
    expect(syncCycleMock).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.refresh();
    });
    expect(syncCycleMock).not.toHaveBeenCalled();

    // Logout + login sur un autre compte.
    mockUserId = 'user-2';
    prepareLoginSyncMock.mockResolvedValue(IDLE_PLAN);
    await rerender(undefined);
    await flush();

    expect(prepareLoginSyncMock).toHaveBeenLastCalledWith('user-2');
    expect(prepareLoginSyncMock).toHaveBeenCalledTimes(2);
    expect(result.current.adoptionPrompt).toBeNull();
    // Le cycle de login du nouveau compte repart (prompt désarmé).
    expect(syncCycleMock).toHaveBeenCalledTimes(1);

    // Le ref est bien remis à zéro : le rafraîchissement manuel n'est plus bloqué.
    await act(async () => {
      await result.current.refresh();
    });
    expect(syncCycleMock).toHaveBeenCalledTimes(2);
  });

  it('changement de compte : le dialogue « compte supprimé » est refermé (P8)', async () => {
    mockIsPremium = true;
    syncCycleMock.mockResolvedValue({ ...CLEAN_CYCLE, accountDeleted: true });

    const { result, rerender } = await mountTrigger();
    expect(result.current.accountDeleted).toBe(true);

    mockUserId = 'user-2';
    syncCycleMock.mockResolvedValue(CLEAN_CYCLE);
    await rerender(undefined);
    await flush();

    expect(result.current.accountDeleted).toBe(false);
  });

  it('refus premium côté serveur : l’état local est aligné sur is_premium()', async () => {
    mockIsPremium = true;
    syncCycleMock.mockResolvedValue({ ...CLEAN_CYCLE, premiumRequired: true });
    isServerPremiumActiveMock.mockResolvedValue(false);

    const { result } = await mountTrigger();

    expect(syncCycleMock).toHaveBeenCalledTimes(1);
    expect(applyServerPremiumMock).toHaveBeenCalledWith(false);
    // Le refus est signalé (compteur consommé par le toast).
    expect(result.current.premiumRefusals).toBe(1);
  });

  it('refus premium sans désaccord serveur : l’état local n’est pas touché', async () => {
    // RPC indisponible (0005 non appliquée, hors ligne) : on ne conclut pas.
    mockIsPremium = true;
    syncCycleMock.mockResolvedValue({ ...CLEAN_CYCLE, premiumRequired: true });
    isServerPremiumActiveMock.mockResolvedValue(undefined);

    const { result } = await mountTrigger();

    expect(applyServerPremiumMock).not.toHaveBeenCalled();
    expect(result.current.premiumRefusals).toBe(0);
  });

  it('une écriture locale déclenche un push debouncé pour le compte courant', async () => {
    mockIsPremium = true;
    jest.useFakeTimers();
    let fireWrite: (() => void) | null = null;
    onSyncWriteMock.mockImplementation((listener: () => void) => {
      fireWrite = listener;
      return () => {};
    });

    await mountTrigger();
    expect(onSyncWriteMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireWrite?.();
    });
    // Debounce : rien n'est poussé immédiatement.
    expect(pushMock).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(pushMock).toHaveBeenCalledWith({ userId: 'user-1' });
  });
});
