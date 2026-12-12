import {
  getAutoSyncEnabled,
  setAutoSyncEnabled,
} from '@/services/sync/autoSyncSetting';
import { useSyncGate } from '@/services/sync/useSyncGate';
import { useEffect, useState } from 'react';

/** Réglage local + gardien premium : verrouillé si la synchro est refusée. */
export function useAutoSyncEnabled() {
  const { gate } = useSyncGate();
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getAutoSyncEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (value: boolean) => {
    const previous = enabled;
    setEnabled(value);
    try {
      await setAutoSyncEnabled(value);
    } catch (e) {
      setEnabled(previous);
      console.warn('[autoSync] persist error', e);
    }
  };

  return { gate, enabled, toggle };
}
