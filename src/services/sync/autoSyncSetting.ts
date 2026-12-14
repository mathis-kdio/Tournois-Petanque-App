/**
 * Réglage « synchronisation automatique ».
 *
 * Ce module ne porte que le réglage local (activé par défaut : aucune valeur
 * stockée = true). La règle « la synchro exige Premium » vit dans
 * `services/purchases/premiumGate`.
 */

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
