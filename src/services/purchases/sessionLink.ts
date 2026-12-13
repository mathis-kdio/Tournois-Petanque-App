/**
 * Coordination « session Supabase ↔ SDK RevenueCat ».
 *
 * `useWebPurchaseRedemption` est monté dans `RootLayout`, donc avant que
 * `SessionProvider` n'ait appelé `Purchases.logIn(userId)`. Une redemption
 * lancée trop tôt s'impute à l'identifiant anonyme du SDK, et le paiement ne
 * remonte dans aucun profil (docs/plan-revenuecat.md § 0). SessionProvider
 * publie donc l'état ici, la redemption l'écoute.
 */

export type SessionLinkState =
  | { status: 'pending' }
  | { status: 'linked'; userId: string }
  | { status: 'not-linked' };

let state: SessionLinkState = { status: 'pending' };
const listeners = new Set<(state: SessionLinkState) => void>();

function publish(next: SessionLinkState): void {
  state = next;
  // Un abonné qui jette ne doit ni interrompre les suivants ni faire échouer
  // l'appelant (un `logIn` réussi serait publié comme un échec de rattachement).
  for (const listener of [...listeners]) {
    try {
      listener(state);
    } catch (e) {
      console.warn('[sessionLink] listener error', e);
    }
  }
}

/** Le SDK est rattaché au compte connecté. */
export function markSessionLinked(userId: string): void {
  publish({ status: 'linked', userId });
}

/** Pas de session, ou échec du logIn : un achat doit être refusé, pas anonymisé. */
export function markSessionNotLinked(): void {
  publish({ status: 'not-linked' });
}

/**
 * S'abonne aux changements. L'état courant est publié immédiatement à
 * l'abonnement : l'appelant n'a pas à « lire puis s'abonner » (course entre les
 * deux), et une redemption ouverte hors session est retentée dès que le
 * rattachement arrive.
 */
export function subscribeSessionLink(
  listener: (state: SessionLinkState) => void,
): () => void {
  listeners.add(listener);
  try {
    listener(state);
  } catch (e) {
    // L'erreur remonte à React (comportement d'un `useEffect`), mais le
    // listener n'est pas laissé en place : sinon l'abonnement fuit et il
    // recevrait les publications suivantes malgré son échec.
    listeners.delete(listener);
    console.warn('[sessionLink] listener error', e);
    throw e;
  }
  return () => {
    listeners.delete(listener);
  };
}
