import { act, renderHook } from '@testing-library/react-native';
import { useGoBack } from './useGoBack';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;

jest.mock('expo-router', () => ({
  useRouter: () => ({
    canGoBack: () => mockCanGoBack,
    back: mockBack,
    replace: mockReplace,
  }),
}));

describe('useGoBack', () => {
  beforeEach(() => {
    mockBack.mockReset();
    mockReplace.mockReset();
    mockCanGoBack = true;
  });

  it('revient en arrière quand la pile le permet', async () => {
    const { result } = await renderHook(() => useGoBack());

    await act(async () => {
      result.current();
    });

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("remplace par l'accueil quand la pile est vide", async () => {
    mockCanGoBack = false;
    const { result } = await renderHook(() => useGoBack());

    await act(async () => {
      result.current();
    });

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockBack).not.toHaveBeenCalled();
  });
});
