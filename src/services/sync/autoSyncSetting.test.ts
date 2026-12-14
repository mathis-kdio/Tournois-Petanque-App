/**
 * Tests du réglage « synchronisation automatique ».
 *
 * Ce module ne porte que la persistance du réglage : la règle premium et la
 * combinaison « premium + réglage » sont testées dans `premiumGate.test.tsx`.
 */

import { AUTO_SYNC_ENABLED_KEY } from '@/utils/async-storage/key';
import { getAutoSyncEnabled, setAutoSyncEnabled } from './autoSyncSetting';

const asyncStorageStore = new Map<string, string>();
const mockGetItem = jest.fn((key: string) =>
  Promise.resolve(asyncStorageStore.get(key) ?? null),
);
const mockSetItem = jest.fn((key: string, value: string) => {
  asyncStorageStore.set(key, value);
  return Promise.resolve();
});

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: any) => mockGetItem(key),
    setItem: (key: any, value: any) => mockSetItem(key, value),
  },
}));

describe('autoSyncSetting', () => {
  beforeEach(() => {
    asyncStorageStore.clear();
    jest.clearAllMocks();
  });

  it('valeur par défaut : activée si jamais enregistrée', async () => {
    await expect(getAutoSyncEnabled()).resolves.toBe(true);
  });

  it('persiste le choix de l’utilisateur', async () => {
    await setAutoSyncEnabled(false);
    expect(asyncStorageStore.get(AUTO_SYNC_ENABLED_KEY)).toBe('false');
    await expect(getAutoSyncEnabled()).resolves.toBe(false);

    await setAutoSyncEnabled(true);
    await expect(getAutoSyncEnabled()).resolves.toBe(true);
  });
});
