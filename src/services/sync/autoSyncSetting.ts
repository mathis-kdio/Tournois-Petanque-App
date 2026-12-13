/**
 * Réglage « synchronisation automatique ».
 *
 * Toute synchro est réservée au premium ; en plus, les déclencheurs automatiques
 * exigent ce réglage local (activé par défaut : aucune valeur stockée = true).
 * Le pull-to-refresh et « forcer la synchronisation » restent manuels.
 */

import { getIsPremium } from '@/services/purchases/premiumStore';
import { AUTO_SYNC_ENABLED_KEY } from '@/utils/async-storage/key';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** Valeur par défaut du réglage, aussi utilisée par l'UI (lecture impossible). */
export const AUTO_SYNC_DEFAULT = true;

/** true par défaut si le réglage n'a jamais été enregistré. */
export async function getAutoSyncEnabled(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(AUTO_SYNC_ENABLED_KEY);
  return raw === null ? AUTO_SYNC_DEFAULT : raw === 'true';
}

export async function setAutoSyncEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTO_SYNC_ENABLED_KEY, String(enabled));
}

/**
 * Règle unique de la synchro : elle est réservée au premium, quel que soit le
 * déclencheur. Les écrans ne décident que de la réaction au refus (paywall ou
 * toast) ; côté React, `usePremiumAccess` porte la même règle de façon réactive.
 * `false` pour un non-premium, quelle que soit la valeur stockée.
 */
export async function canAutoSync(): Promise<boolean> {
  if (!getIsPremium()) {
    return false;
  }
  return getAutoSyncEnabled();
}
