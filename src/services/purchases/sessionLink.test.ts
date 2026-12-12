/**
 * La redemption d'un lien de paiement ne doit jamais partir avant
 * `Purchases.logIn(userId)`, sinon l'achat s'attache à l'identifiant anonyme.
 */

type SessionLinkModule = typeof import('./sessionLink');

/**
 * L'état est un singleton de module : chaque test repart d'un module neuf pour
 * retrouver l'état initial `pending`, sans exposer de fonction de reset en prod.
 */
function freshModule(): SessionLinkModule {
  jest.resetModules();
  return jest.requireActual<SessionLinkModule>('./sessionLink');
}

describe('sessionLink', () => {
  it("reste en attente tant que SessionProvider n'a rien publié", async () => {
    const { whenSessionLinked } = freshModule();

    // Aucun timeout utile : on renonce et l'appelant refusera la redemption.
    await expect(whenSessionLinked(5)).resolves.toEqual({ status: 'pending' });
  });

  it('résout immédiatement quand le SDK est déjà rattaché', async () => {
    const { markSessionLinked, whenSessionLinked } = freshModule();
    markSessionLinked('user-1');

    await expect(whenSessionLinked()).resolves.toEqual({
      status: 'linked',
      userId: 'user-1',
    });
  });

  it("résout l'attente en cours dès que le rattachement aboutit (course redemption/logIn)", async () => {
    const { markSessionLinked, whenSessionLinked } = freshModule();

    // La redemption attend ici…
    const waiting = whenSessionLinked(50);
    // …et SessionProvider publie le rattachement juste après.
    markSessionLinked('user-2');

    await expect(waiting).resolves.toEqual({
      status: 'linked',
      userId: 'user-2',
    });
  });

  it("résout 'not-linked' quand il n'y a pas de session", async () => {
    const { markSessionNotLinked, whenSessionLinked } = freshModule();

    const waiting = whenSessionLinked(50);
    markSessionNotLinked();

    await expect(waiting).resolves.toEqual({ status: 'not-linked' });
  });

  it('ignore un rattachement tardif une fois la promesse résolue', async () => {
    const { markSessionLinked, whenSessionLinked } = freshModule();

    const waiting = whenSessionLinked(5);
    await expect(waiting).resolves.toEqual({ status: 'pending' });

    // Un logIn qui arrive après coup ne doit pas ressusciter l'attente échue.
    markSessionLinked('late');
    await expect(waiting).resolves.toEqual({ status: 'pending' });

    // Mais l'état est bien publié pour les appels suivants.
    await expect(whenSessionLinked()).resolves.toEqual({
      status: 'linked',
      userId: 'late',
    });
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

    expect(statuses).toEqual(['linked', 'not-linked']);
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
});
