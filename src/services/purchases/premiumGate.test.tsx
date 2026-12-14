import { renderHook } from '@testing-library/react-native';
import { canRunSync, usePremiumGate } from './premiumGate';

let mockIsPremium = false;
let mockIsLoading = false;
let mockIsAvailable = true;
const mockNavigate = jest.fn();
const mockGetAutoSyncEnabled = jest.fn(async () => true);

jest.mock('@/services/purchases/premiumStore', () => ({
  usePremiumState: () => ({
    isPremium: mockIsPremium,
    isLoading: mockIsLoading,
  }),
  isPremiumAvailable: () => mockIsAvailable,
  getIsPremium: () => mockIsPremium,
}));

jest.mock('@/services/sync/autoSyncSetting', () => ({
  getAutoSyncEnabled: () => mockGetAutoSyncEnabled(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

describe('usePremiumGate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPremium = false;
    mockIsLoading = false;
    mockIsAvailable = true;
  });

  it("garde : refuse l'action et ouvre le paywall hors premium", async () => {
    const { result } = await renderHook(() => usePremiumGate());

    expect(result.current.guard()).toBe(false);
    expect(mockNavigate).toHaveBeenCalledWith('/paywall');
  });

  it('garde : laisse passer un premium sans naviguer', async () => {
    mockIsPremium = true;
    const { result } = await renderHook(() => usePremiumGate());

    expect(result.current.state).toBe('granted');
    expect(result.current.guard()).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('garde : ne conclut pas et refuse pendant le chargement du statut', async () => {
    // Course au démarrage : isPremium vaut false tant que le store n'a pas
    // répondu. L'action est refusée — l'appelant affiche un état neutre — et le
    // paywall n'est pas ouvert sur un statut encore inconnu.
    mockIsLoading = true;
    const { result } = await renderHook(() => usePremiumGate());

    expect(result.current.state).toBe('pending');
    expect(result.current.guard()).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('garde : sans clé RevenueCat, laisse passer sans paywall', async () => {
    mockIsAvailable = false;
    const { result } = await renderHook(() => usePremiumGate());

    expect(result.current.state).toBe('unavailable');
    expect(result.current.guard()).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("garde : la réaction 'none' ne navigue jamais", async () => {
    const { result } = await renderHook(() => usePremiumGate());

    expect(result.current.guard('none')).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('canRunSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAvailable = true;
    mockIsPremium = false;
    mockGetAutoSyncEnabled.mockResolvedValue(true);
  });

  it('non premium : refuse les deux déclencheurs', async () => {
    await expect(canRunSync('auto')).resolves.toBe(false);
    await expect(canRunSync('manual')).resolves.toBe(false);
  });

  it('premium + réglage activé : autorise les deux déclencheurs', async () => {
    mockIsPremium = true;
    await expect(canRunSync('auto')).resolves.toBe(true);
    await expect(canRunSync('manual')).resolves.toBe(true);
  });

  it('premium + réglage désactivé : seul le manuel reste ouvert', async () => {
    mockIsPremium = true;
    mockGetAutoSyncEnabled.mockResolvedValue(false);

    await expect(canRunSync('auto')).resolves.toBe(false);
    await expect(canRunSync('manual')).resolves.toBe(true);
  });

  it('sans clé RevenueCat : laisse partir la tentative (la RLS tranche)', async () => {
    mockIsAvailable = false;

    await expect(canRunSync('auto')).resolves.toBe(true);
    await expect(canRunSync('manual')).resolves.toBe(true);
  });
});
