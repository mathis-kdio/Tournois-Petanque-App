/**
 * Tests du réglage « synchronisation automatique ».
 *
 * Couvre : valeur par défaut (true), persistance du choix, et la règle
 * métier — toute synchro est réservée au premium (getIsPremium), et les
 * déclencheurs automatiques exigent en plus le réglage activé.
 */

import { AUTO_SYNC_ENABLED_KEY } from '@/utils/async-storage/key';
import {
  checkSyncGate,
  getAutoSyncEnabled,
  isAutoSyncActive,
  setAutoSyncEnabled,
  toSyncGate,
} from './autoSyncSetting';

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

const mockGetIsPremium = jest.fn((): boolean => false);

jest.mock('@/services/purchases/premiumStore', () => ({
  getIsPremium: () => mockGetIsPremium(),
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

  it('premium + réglage activé → synchro auto active', async () => {
    mockGetIsPremium.mockReturnValue(true);
    await expect(isAutoSyncActive()).resolves.toBe(true);
  });

  it('premium + réglage désactivé → synchro auto inactive', async () => {
    mockGetIsPremium.mockReturnValue(true);
    await setAutoSyncEnabled(false);
    await expect(isAutoSyncActive()).resolves.toBe(false);
  });

  it('non premium → synchro auto inactive même si le réglage est activé', async () => {
    mockGetIsPremium.mockReturnValue(false);
    await expect(isAutoSyncActive()).resolves.toBe(false);

    await setAutoSyncEnabled(true);
    await expect(isAutoSyncActive()).resolves.toBe(false);
  });

  it('toSyncGate : seule définition de la règle', () => {
    expect(toSyncGate(true)).toBe('allowed');
    expect(toSyncGate(false)).toBe('premium_required');
  });

  it('checkSyncGate reflète uniquement le statut premium', () => {
    mockGetIsPremium.mockReturnValue(true);
    expect(checkSyncGate()).toBe('allowed');

    mockGetIsPremium.mockReturnValue(false);
    expect(checkSyncGate()).toBe('premium_required');
  });

  it('le réglage auto ne change pas le droit de synchroniser', async () => {
    // Réglage désactivé : le refresh manuel reste ouvert à un premium…
    await setAutoSyncEnabled(false);
    mockGetIsPremium.mockReturnValue(true);
    expect(checkSyncGate()).toBe('allowed');

    // …et reste fermé à un non-premium.
    mockGetIsPremium.mockReturnValue(false);
    expect(checkSyncGate()).toBe('premium_required');
  });
});
