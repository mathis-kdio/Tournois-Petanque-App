import { renderHook } from '@testing-library/react-native';
import { usePremiumAccess } from './usePremiumAccess';

let mockIsPremium = false;
const mockPush = jest.fn();

jest.mock('@/services/purchases/premiumStore', () => ({
  usePremium: () => ({ isPremium: mockIsPremium, isLoading: false }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

describe('usePremiumAccess', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPremium = false;
  });

  it('expose le statut premium du store', async () => {
    mockIsPremium = true;
    expect(
      (await renderHook(() => usePremiumAccess())).result.current.isPremium,
    ).toBe(true);

    mockIsPremium = false;
    expect(
      (await renderHook(() => usePremiumAccess())).result.current.isPremium,
    ).toBe(false);
  });

  it("garde : refuse l'action et ouvre le paywall hors premium", async () => {
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(false);
    expect(mockPush).toHaveBeenCalledWith('/paywall');
  });

  it('garde : laisse passer un premium sans naviguer', async () => {
    mockIsPremium = true;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
