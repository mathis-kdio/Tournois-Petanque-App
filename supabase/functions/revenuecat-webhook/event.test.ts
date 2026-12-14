import {
  analyseEvent,
  isIgnored,
  timingSafeEqual,
  toIso,
  type RevenueCatEvent,
} from './event.ts';

describe('analyseEvent - entitlements visés', () => {
  it('ignore un event qui ne cite aucun entitlement', () => {
    // Fail-closed : l'absence d'identifiant ne vaut pas « premium ».
    expect(analyseEvent({ type: 'RENEWAL' })).toEqual({
      skipped: 'other entitlement',
    });
    expect(analyseEvent({ type: 'RENEWAL', entitlement_ids: null })).toEqual({
      skipped: 'other entitlement',
    });
  });

  it('ignore un event dont entitlement_ids est vide', () => {
    expect(analyseEvent({ type: 'RENEWAL', entitlement_ids: [] })).toEqual({
      skipped: 'other entitlement',
    });
  });

  it('applique un event dont entitlement_ids vaut premium', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      entitlement_ids: ['premium'],
    });
    expect(analysis).toEqual({
      isPremium: true,
      expiresAt: undefined,
      eventAt: null,
    });
  });

  it('applique un event dont entitlement_ids contient premium', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      entitlement_ids: ['autre', 'premium'],
    });
    expect(isIgnored(analysis)).toBe(false);
  });

  it('ignore un event rattaché à un autre entitlement', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      entitlement_ids: ['autre'],
    });
    expect(analysis).toEqual({ skipped: 'other entitlement' });
  });

  it('applique un event v1 dont entitlement_id vaut premium', () => {
    const analysis = analyseEvent({
      type: 'INITIAL_PURCHASE',
      entitlement_id: 'premium',
    });
    expect(isIgnored(analysis)).toBe(false);
  });

  it('ignore un event v1 rattaché à un autre entitlement', () => {
    expect(
      analyseEvent({ type: 'INITIAL_PURCHASE', entitlement_id: 'autre' }),
    ).toEqual({ skipped: 'other entitlement' });
  });
});

describe('analyseEvent - mapping des types', () => {
  const expiration = 1767225600000; // 2026-01-01T00:00:00Z
  const cases: Array<[string, boolean | undefined, string | null | undefined]> =
    [
      ['INITIAL_PURCHASE', true, '2026-01-01T00:00:00.000Z'],
      ['RENEWAL', true, '2026-01-01T00:00:00.000Z'],
      ['UNCANCELLATION', true, '2026-01-01T00:00:00.000Z'],
      ['PRODUCT_CHANGE', true, '2026-01-01T00:00:00.000Z'],
      ['NON_RENEWING_PURCHASE', true, '2026-01-01T00:00:00.000Z'],
      ['EXPIRATION', undefined, '2026-01-01T00:00:00.000Z'],
      ['REFUND', false, '2026-01-01T00:00:00.000Z'],
      ['CANCELLATION', undefined, undefined],
      ['BILLING_ISSUE', undefined, undefined],
      ['TRANSFER', undefined, undefined],
      ['SUBSCRIBER_ALIAS', undefined, undefined],
    ];

  it.each(cases)('%s => isPremium %s', (type, isPremium, expiresAt) => {
    const analysis = analyseEvent({
      type,
      entitlement_ids: ['premium'],
      expiration_at_ms: expiration,
    });
    expect(analysis).toEqual({
      isPremium,
      expiresAt,
      eventAt: null,
    });
  });

  it('ignore un type inconnu (dont TEST)', () => {
    expect(
      analyseEvent({ type: 'TEST', entitlement_ids: ['premium'] }),
    ).toEqual({ skipped: 'unknown event type' });
    expect(
      analyseEvent({ type: 'WHATEVER', entitlement_ids: ['premium'] }),
    ).toEqual({ skipped: 'unknown event type' });
  });

  it('ignore un event absent', () => {
    expect(analyseEvent(undefined)).toEqual({ skipped: 'other entitlement' });
  });
});

describe('analyseEvent - environnement', () => {
  const granted = {
    isPremium: true,
    expiresAt: undefined,
    eventAt: null,
  };
  const premiumEvent: RevenueCatEvent = {
    type: 'RENEWAL',
    entitlement_ids: ['premium'],
  };

  it('ignore un event venu du sandbox', () => {
    expect(analyseEvent({ ...premiumEvent, environment: 'SANDBOX' })).toEqual({
      skipped: 'environment SANDBOX',
    });
  });

  it('refuse le sandbox avant même la garde d entitlement', () => {
    expect(analyseEvent({ type: 'RENEWAL', environment: 'SANDBOX' })).toEqual({
      skipped: 'environment SANDBOX',
    });
  });

  it('applique un event de production', () => {
    expect(
      analyseEvent({ ...premiumEvent, environment: 'PRODUCTION' }),
    ).toEqual(granted);
  });

  it('applique un event sans champ environment', () => {
    expect(analyseEvent(premiumEvent)).toEqual(granted);
    expect(analyseEvent({ ...premiumEvent, environment: null })).toEqual(
      granted,
    );
  });

  it('applique un SANDBOX pour un compte de test autorisé', () => {
    // `allowSandbox` vient du handler, après lecture de profiles.is_tester.
    expect(
      analyseEvent(
        { ...premiumEvent, environment: 'SANDBOX' },
        { allowSandbox: true },
      ),
    ).toEqual(granted);
  });

  it("ne lève la garde que pour SANDBOX, pas pour un autre environnement", () => {
    expect(
      analyseEvent(
        { ...premiumEvent, environment: 'STAGING' },
        { allowSandbox: true },
      ),
    ).toEqual({ skipped: 'environment STAGING' });
  });
});

describe('analyseEvent - priorité a entitlements', () => {
  it('lit is_active et expires_date de l entitlement premium', () => {
    const event: RevenueCatEvent = {
      type: 'RENEWAL',
      entitlement_ids: ['premium'],
      entitlements: {
        premium: { is_active: false, expires_date: '2026-02-01T00:00:00Z' },
      },
    };
    expect(analyseEvent(event)).toEqual({
      isPremium: false,
      expiresAt: '2026-02-01T00:00:00Z',
      eventAt: null,
    });
  });

  it('efface la date quand entitlement.expires_date est null', () => {
    const event: RevenueCatEvent = {
      type: 'REFUND',
      entitlement_ids: ['premium'],
      entitlements: { premium: { is_active: false, expires_date: null } },
    };
    expect(analyseEvent(event)).toEqual({
      isPremium: false,
      expiresAt: null,
      eventAt: null,
    });
  });

  it('ne révoque pas un RENEWAL dont l entitlement n a pas is_active', () => {
    // Payload réel sans is_active : le type doit reprendre la main, sinon
    // chaque renouvellement retirerait le premium à un abonné qui paie.
    const event: RevenueCatEvent = {
      type: 'RENEWAL',
      entitlement_ids: ['premium'],
      entitlements: { premium: { expires_date: '2026-02-01T00:00:00Z' } },
    };
    expect(analyseEvent(event)).toEqual({
      isPremium: true,
      expiresAt: '2026-02-01T00:00:00Z',
      eventAt: null,
    });
  });

  it('retombe sur le type pour EXPIRATION sans is_active', () => {
    const event: RevenueCatEvent = {
      type: 'EXPIRATION',
      entitlement_ids: ['premium'],
      entitlements: { premium: { expires_date: '2026-02-01T00:00:00Z' } },
    };
    expect(analyseEvent(event)).toEqual({
      isPremium: undefined,
      expiresAt: '2026-02-01T00:00:00Z',
      eventAt: null,
    });
  });

  it('remonte l horodatage de event en ISO', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      entitlement_ids: ['premium'],
      event_timestamp_ms: 1767225600000,
    });
    expect(analysis).toMatchObject({ eventAt: '2026-01-01T00:00:00.000Z' });
  });

  it('ignore un horodatage inexploitable sans lever', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      entitlement_ids: ['premium'],
      event_timestamp_ms: 'pas une date',
    });
    expect(analysis).toMatchObject({ eventAt: null });
  });
});

describe('toIso', () => {
  it.each([
    [null],
    [undefined],
    [''],
    ['abc'],
    [Number.NaN],
    [0],
    [-5],
    [1e20],
  ])('renvoie undefined pour %p', (value) => {
    expect(toIso(value)).toBeUndefined();
  });

  it('convertit des millisecondes epoch en ISO', () => {
    expect(toIso(1767225600000)).toBe('2026-01-01T00:00:00.000Z');
    expect(toIso('1767225600000')).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('timingSafeEqual', () => {
  it('accepte des chaines identiques', () => {
    expect(timingSafeEqual('Bearer secret', 'Bearer secret')).toBe(true);
  });

  it('refuse des chaines de longueurs differentes', () => {
    expect(timingSafeEqual('Bearer secret', 'Bearer secre')).toBe(false);
    expect(timingSafeEqual('Bearer secre', 'Bearer secret')).toBe(false);
  });

  it('refuse des chaines de meme longueur differentes', () => {
    expect(timingSafeEqual('Bearer secret', 'Bearer secreT')).toBe(false);
    expect(timingSafeEqual('Bearer secret', 'Xearer secret')).toBe(false);
  });

  it('refuse un prefixe commun de longueur differente', () => {
    // Le bourrage a 0 ne doit pas transformer un prefixe en egalite.
    expect(timingSafeEqual('Bearer secret', 'Bearer secret ')).toBe(false);
    expect(timingSafeEqual('Bearer secret ', 'Bearer secret')).toBe(false);
    expect(timingSafeEqual('Bearer secret', 'Bearer secretXYZ')).toBe(false);
  });

  it('refuse une chaine vide face a un secret', () => {
    expect(timingSafeEqual('', 'Bearer secret')).toBe(false);
    expect(timingSafeEqual('Bearer secret', '')).toBe(false);
  });

  it('accepte deux chaines vides', () => {
    expect(timingSafeEqual('', '')).toBe(true);
  });
});
