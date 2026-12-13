/**
 * La redemption d'un lien de paiement ne doit jamais partir avant
 * `Purchases.logIn(userId)`, sinon l'achat s'attache à l'identifiant anonyme.
 */

type SessionLinkModule = typeof import('./sessionLink');
type SessionLinkState = import('./sessionLink').SessionLinkState;

/**
 * L'état est un singleton de module : chaque test repart d'un module neuf pour
 * retrouver l'état initial `pending`, sans exposer de fonction de reset en prod.
 */
function freshModule(): SessionLinkModule {
  jest.resetModules();
  return jest.requireActual<SessionLinkModule>('./sessionLink');
}

describe('sessionLink', () => {
  it("publie l'état courant dès l'abonnement (pending au démarrage)", () => {
    const { subscribeSessionLink } = freshModule();
    const statuses: string[] = [];

    subscribeSessionLink((s) => statuses.push(s.status));

    // Pas de « lire puis s'abonner » : la course entre les deux disparaît.
    expect(statuses).toEqual(['pending']);
  });

  it('publie immédiatement un rattachement déjà effectué', () => {
    const { markSessionLinked, subscribeSessionLink } = freshModule();
    markSessionLinked('user-1');
    const received: unknown[] = [];

    subscribeSessionLink((s) => received.push(s));

    expect(received).toEqual([{ status: 'linked', userId: 'user-1' }]);
  });

  it("notifie les abonnés à chaque changement d'état", () => {
    const { markSessionLinked, markSessionNotLinked, subscribeSessionLink } =
      freshModule();
    const statuses: string[] = [];
    const unsubscribe = subscribeSessionLink((s) => statuses.push(s.status));

    markSessionLinked('user-4');
    markSessionNotLinked();
    unsubscribe();
    markSessionLinked('user-5'); // après désabonnement : ignoré

    expect(statuses).toEqual(['pending', 'linked', 'not-linked']);
  });

  it('permet à la redemption de repartir quand la session arrive après coup', () => {
    const { markSessionLinked, markSessionNotLinked, subscribeSessionLink } =
      freshModule();

    // Lien de retour de paiement ouvert hors session : la redemption ne fait
    // rien et attend un changement.
    markSessionNotLinked();
    let redeemedFor: string | null = null;
    const unsubscribe = subscribeSessionLink((s) => {
      if (s.status === 'linked') redeemedFor = s.userId;
    });
    expect(redeemedFor).toBeNull();

    // L'utilisateur se connecte sans recharger la page.
    markSessionLinked('user-6');
    unsubscribe();

    expect(redeemedFor).toBe('user-6');
  });

  it("n'abonne pas un listener qui jette à l'abonnement", () => {
    const { markSessionLinked, subscribeSessionLink } = freshModule();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const statuses: string[] = [];
    const listener = (s: SessionLinkState) => {
      statuses.push(s.status);
      throw new Error('boom');
    };

    // L'erreur remonte (un `useEffect` la verrait), sans laisser de fuite.
    expect(() => subscribeSessionLink(listener)).toThrow('boom');

    markSessionLinked('user-7');
    expect(statuses).toEqual(['pending']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
