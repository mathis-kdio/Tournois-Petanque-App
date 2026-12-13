import { renderHook } from '@testing-library/react-native';
import { useSyncAccessGuard, useSyncGate } from './useSyncGate';

let mockIsPremium = false;
const mockPush = jest.fn();

jest.mock('@/services/purchases/premiumStore', () => ({
  usePremium: () => ({
    isPremium: mockIsPremium,
    isLoading: false,
    refresh: async () => undefined,
  }),
}));

// `useSyncGate` réexporte la règle pure de `autoSyncSetting`, qui importe
// AsyncStorage : on garde la vraie règle, on neutralise seulement le stockage.
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

describe('useSyncGate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPremium = false;
  });

  it('gate : allowed pour un premium, premium_required sinon', async () => {
    mockIsPremium = true;
    expect((await renderHook(() => useSyncGate())).result.current).toBe(
      'allowed',
    );

    mockIsPremium = false;
    expect((await renderHook(() => useSyncGate())).result.current).toBe(
      'premium_required',
    );
  });

  it("garde : refuse l'action et ouvre le paywall hors premium", async () => {
    const { result } = await renderHook(() => useSyncAccessGuard());

    expect(result.current()).toBe(false);
    expect(mockPush).toHaveBeenCalledWith('/paywall');
  });

  it('garde : laisse passer un premium sans naviguer', async () => {
    mockIsPremium = true;
    const { result } = await renderHook(() => useSyncAccessGuard());

    expect(result.current()).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
