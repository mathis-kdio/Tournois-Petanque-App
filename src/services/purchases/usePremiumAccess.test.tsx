import { renderHook } from '@testing-library/react-native';
import { usePremiumAccess } from './usePremiumAccess';

let mockIsPremium = false;
let mockIsLoading = false;
const mockNavigate = jest.fn();

jest.mock('@/services/purchases/premiumStore', () => ({
  usePremiumState: () => ({
    isPremium: mockIsPremium,
    isLoading: mockIsLoading,
  }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

describe('usePremiumAccess', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPremium = false;
    mockIsLoading = false;
  });

  it("garde : refuse l'action et ouvre le paywall hors premium", async () => {
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(false);
    expect(mockNavigate).toHaveBeenCalledWith('/paywall');
  });

  it('garde : laisse passer un premium sans naviguer', async () => {
    mockIsPremium = true;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('garde : ne conclut pas pendant le chargement du statut', async () => {
    // Course au démarrage : isPremium vaut false tant que le store n'a pas
    // répondu. Un abonné ne doit pas être envoyé au paywall pour autant.
    mockIsLoading = true;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
