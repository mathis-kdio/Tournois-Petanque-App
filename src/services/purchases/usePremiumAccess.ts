import { usePremiumState } from '@/services/purchases/premiumStore';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

export function usePremiumAccess(): {
  isPremium: boolean;
  isLoading: boolean;
  guard: () => boolean;
} {
  const { isPremium, isLoading } = usePremiumState();
  const { navigate } = useRouter();

  /**
   * Garde unique des actions premium. Pendant le chargement du statut on ne
   * conclut pas et on n'agit pas : l'action est refusée et l'appelant affiche un
   * état neutre, plutôt que d'ouvrir un paywall fondé sur un `isPremium` encore
   * faux par défaut.
   */
  const guard = useCallback(() => {
    if (isPremium) {
      return true;
    }
    if (!isLoading) {
      navigate('/paywall');
    }
    return false;
  }, [isPremium, isLoading, navigate]);

  return { isPremium, isLoading, guard };
}
