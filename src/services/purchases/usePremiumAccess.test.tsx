import { renderHook } from '@testing-library/react-native';
import { usePremiumAccess } from './usePremiumAccess';

let mockIsPremium = false;
let mockIsLoading = false;
let mockIsAvailable = true;
const mockNavigate = jest.fn();

jest.mock('@/services/purchases/premiumStore', () => ({
  usePremiumState: () => ({
    isPremium: mockIsPremium,
    isLoading: mockIsLoading,
  }),
  isPremiumAvailable: () => mockIsAvailable,
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

describe('usePremiumAccess', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPremium = false;
    mockIsLoading = false;
    mockIsAvailable = true;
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

  it('garde : ne conclut pas et refuse l’action pendant le chargement du statut', async () => {
    // Course au démarrage : isPremium vaut false tant que le store n'a pas
    // répondu. L'action est refusée — l'appelant affiche un état neutre — et le
    // paywall n'est pas ouvert sur un statut encore inconnu.
    mockIsLoading = true;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.guard()).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('expose isLoading pour que l’appelant affiche un état neutre', async () => {
    mockIsLoading = true;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.isLoading).toBe(true);
  });

  it('sans clé RevenueCat, laisse passer sans ouvrir de paywall', async () => {
    // Aucun achat n'est possible : la garde ne doit pas mener à un cul-de-sac,
    // c'est la RLS serveur qui tranche pour les fonctions premium.
    mockIsAvailable = false;
    const { result } = await renderHook(() => usePremiumAccess());

    expect(result.current.isAvailable).toBe(false);
    expect(result.current.guard()).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
