/**
 * Coordination « session Supabase ↔ SDK RevenueCat ».
 *
 * `useWebPurchaseRedemption` est monté dans `RootLayout`, donc avant que
 * `SessionProvider` n'ait appelé `Purchases.logIn(userId)`. Une redemption
 * lancée trop tôt s'impute à l'identifiant anonyme du SDK, et le paiement ne
 * remonte dans aucun profil (docs/plan-revenuecat.md § 0). SessionProvider
 * publie donc l'état ici, la redemption l'attend.
 */

export type SessionLinkState =
  | { status: 'pending' }
  | { status: 'linked'; userId: string }
  | { status: 'not-linked' };

/** Délai max d'attente avant de renoncer à la redemption (restauration lente). */
const DEFAULT_TIMEOUT_MS = 10_000;

let state: SessionLinkState = { status: 'pending' };
let waiters: (() => void)[] = [];
let listeners = new Set<(state: SessionLinkState) => void>();

function notify(): void {
  const pending = waiters;
  waiters = [];
  pending.forEach((resolve) => resolve());
  listeners.forEach((listener) => listener(state));
}

/** Le SDK est rattaché au compte connecté. */
export function markSessionLinked(userId: string): void {
  state = { status: 'linked', userId };
  notify();
}

/** Pas de session, ou échec du logIn : un achat doit être refusé, pas anonymisé. */
export function markSessionNotLinked(): void {
  state = { status: 'not-linked' };
  notify();
}

/** S'abonne aux changements : permet de retenter une redemption ouverte hors session. */
export function subscribeSessionLink(
  listener: (state: SessionLinkState) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Résout dès que l'état sort de `pending`. Au-delà de `timeoutMs`, renvoie
 * l'état courant (donc `pending` en cas de blocage) : l'appelant doit alors
 * refuser la redemption plutôt que de risquer un rattachement anonyme.
 */
export function whenSessionLinked(
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<SessionLinkState> {
  if (state.status !== 'pending') {
    return Promise.resolve(state);
  }

  return new Promise<SessionLinkState>((resolve) => {
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(state);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      waiters = waiters.filter((w) => w !== finish);
      resolve(state);
    }, timeoutMs);

    waiters.push(finish);
  });
}
