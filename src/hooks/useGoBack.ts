import { useRouter } from 'expo-router';
import { useCallback } from 'react';

/**
 * Retour arrière sûr : `/` quand la pile est vide, ce qui arrive si l'écran est
 * la route initiale (deep link, retour Stripe sur `/paywall`).
 */
export function useGoBack(): () => void {
  const router = useRouter();
  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }, [router]);
}
