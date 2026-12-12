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

/** true par défaut si le réglage n'a jamais été enregistré. */
export async function getAutoSyncEnabled(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(AUTO_SYNC_ENABLED_KEY);
  return raw === null ? true : raw === 'true';
}

export async function setAutoSyncEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTO_SYNC_ENABLED_KEY, String(enabled));
}

/** Toute synchro, automatique ou manuelle, est réservée au premium. */
export function isSyncAllowed(): boolean {
  return getIsPremium();
}

export type SyncGateResult = 'allowed' | 'premium_required';

/** Point d'entrée unique de la règle : les écrans ne décident que de la réaction. */
export function checkSyncGate(): SyncGateResult {
  return isSyncAllowed() ? 'allowed' : 'premium_required';
}

/** false pour un non-premium, quelle que soit la valeur stockée. */
export async function isAutoSyncActive(): Promise<boolean> {
  if (!isSyncAllowed()) return false;
  return getAutoSyncEnabled();
}
