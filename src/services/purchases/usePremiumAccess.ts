import {
  useIsPremium,
  usePremiumLoading,
} from '@/services/purchases/premiumStore';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

export function usePremiumAccess(): {
  isPremium: boolean;
  guard: () => boolean;
} {
  const isPremium = useIsPremium();
  const isLoading = usePremiumLoading();
  const { navigate } = useRouter();

  const guard = useCallback(() => {
    if (isPremium || isLoading) {
      return true;
    }
    navigate('/paywall');
    return false;
  }, [isPremium, isLoading, navigate]);

  return { isPremium, guard };
}
