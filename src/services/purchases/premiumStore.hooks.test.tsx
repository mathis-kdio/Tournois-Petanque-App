import { act, renderHook } from '@testing-library/react-native';
import type { CustomerInfo } from 'react-native-purchases';
import {
  applyCustomerInfo,
  applyLoginCustomerInfo,
  resetPremium,
  settlePremiumLoading,
  usePremiumState,
} from './premiumStore';

jest.mock('./revenuecat', () => ({
  revenueCat: {
    isPurchasesConfigured: () => true,
    getCustomerInfo: jest.fn(),
    restorePurchases: jest.fn(),
    addCustomerInfoListener: jest.fn(async () => {}),
  },
}));

const activeInfo = {
  entitlements: { active: { premium: { identifier: 'premium' } } },
} as unknown as CustomerInfo;

const inactiveInfo = {
  entitlements: { active: {} },
} as unknown as CustomerInfo;

describe('usePremiumState', () => {
  it('expose isPremium et isLoading dans un seul abonnement', async () => {
    const { result } = await renderHook(() => usePremiumState());

    // Clé API présente : la première lecture n'est pas encore terminée.
    expect(result.current).toEqual({
      isPremium: false,
      isLoading: true,
      managementUrl: null,
    });

    await act(async () => {
      applyCustomerInfo(activeInfo);
    });
    expect(result.current.isPremium).toBe(true);
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      applyCustomerInfo(inactiveInfo);
    });
    expect(result.current.isPremium).toBe(false);
  });

  it('referme le chargement quand le logIn fournit le customerInfo', async () => {
    const { result } = await renderHook(() => usePremiumState());

    await act(async () => {
      resetPremium();
    });
    expect(result.current).toEqual({
      isPremium: false,
      isLoading: true,
      managementUrl: null,
    });

    await act(async () => {
      applyLoginCustomerInfo(activeInfo);
    });
    expect(result.current).toEqual({
      isPremium: true,
      isLoading: false,
      managementUrl: null,
    });
  });

  it('referme le chargement quand le rattachement échoue', async () => {
    const { result } = await renderHook(() => usePremiumState());

    await act(async () => {
      resetPremium();
    });
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      settlePremiumLoading();
    });
    expect(result.current).toEqual({
      isPremium: false,
      isLoading: false,
      managementUrl: null,
    });
  });
});
