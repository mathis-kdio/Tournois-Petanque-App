import {
  isPremiumAvailable,
  usePremiumState,
} from '@/services/purchases/premiumStore';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

export function usePremiumAccess(): {
  isPremium: boolean;
  isLoading: boolean;
  /** false = aucune clé RevenueCat : achat et gestion impossibles. */
  isAvailable: boolean;
  guard: () => boolean;
} {
  const { isPremium, isLoading } = usePremiumState();
  const { navigate } = useRouter();
  // Constante de build : la clé ne change pas à l'exécution.
  const isAvailable = isPremiumAvailable();

  /**
   * Garde unique des actions premium. Pendant le chargement du statut on ne
   * conclut pas et on n'agit pas : l'action est refusée et l'appelant affiche un
   * état neutre, plutôt que d'ouvrir un paywall fondé sur un `isPremium` encore
   * faux par défaut.
   *
   * SDK non configuré : l'app ne peut rien conclure ni rien vendre, donc la
   * garde laisse passer et c'est le serveur (RLS) qui tranche — ouvrir un
   * paywall serait un cul-de-sac.
   */
  const guard = useCallback(() => {
    if (!isAvailable) {
      return true;
    }
    if (isPremium) {
      return true;
    }
    if (!isLoading) {
      navigate('/paywall');
    }
    return false;
  }, [isAvailable, isPremium, isLoading, navigate]);

  return { isPremium, isLoading, isAvailable, guard };
}
