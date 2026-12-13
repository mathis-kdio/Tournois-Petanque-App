import { usePremium } from '@/services/purchases/premiumStore';
import { useRouter } from 'expo-router';

/**
 * Gardien premium réactif : les écrans ne décident que de la réaction au refus.
 * La règle elle-même vit dans le store (`isPremium`) ; ce hook l'expose au rendu
 * et fournit la réaction commune — ouvrir le paywall.
 *
 *   const { isPremium, guard } = usePremiumAccess();
 *   const onPress = () => {
 *     if (!guard()) return;
 *     …
 *   };
 */
export function usePremiumAccess(): {
  isPremium: boolean;
  guard: () => boolean;
} {
  // Une seule souscription au store : `isPremium` et `guard` partagent l'état.
  const { isPremium } = usePremium();
  const router = useRouter();

  const guard = () => {
    if (isPremium) {
      return true;
    }
    router.push('/paywall');
    return false;
  };

  return { isPremium, guard };
}
