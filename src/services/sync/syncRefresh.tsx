/**
 * Contexte pull-to-refresh manuel.
 *
 * Module volontairement séparé des déclencheurs (`syncTrigger`) : les écrans de
 * liste n'ont besoin que de `{ refresh, isSyncing }`, pas du cycle de vie, des
 * dialogues ni du réseau que porte le hook de déclenchement.
 */
import { createContext, use } from 'react';

export interface SyncRefreshContextValue {
  /** Lance un cycle complet (pull + push) à la demande de l'utilisateur. */
  refresh: () => Promise<void>;
  /** Un cycle de synchro est en cours (automatique ou manuel). */
  isSyncing: boolean;
}

export const SyncRefreshContext = createContext<SyncRefreshContextValue | null>(
  null,
);

/**
 * Accès au pull-to-refresh manuel depuis les écrans de liste.
 * Hors provider (tests), retourne des no-op.
 */
export function useSyncRefresh(): SyncRefreshContextValue {
  return (
    use(SyncRefreshContext) ?? {
      refresh: async () => {
        /**/
      },
      isSyncing: false,
    }
  );
}
