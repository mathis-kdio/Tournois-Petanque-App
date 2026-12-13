import {
  analyseEvent,
  isIgnored,
  timingSafeEqual,
  toIso,
  type RevenueCatEvent,
} from './event.ts';

describe('analyseEvent - entitlements visés', () => {
  it('applique un event sans identifiant d entitlement', () => {
    const analysis = analyseEvent({ type: 'RENEWAL' });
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
    const analysis = analyseEvent({ type, expiration_at_ms: expiration });
    expect(analysis).toEqual({
      isPremium,
      expiresAt,
      eventAt: null,
    });
  });

  it('ignore un type inconnu (dont TEST)', () => {
    expect(analyseEvent({ type: 'TEST' })).toEqual({
      skipped: 'unknown event type',
    });
    expect(analyseEvent({ type: 'WHATEVER' })).toEqual({
      skipped: 'unknown event type',
    });
    expect(analyseEvent(undefined)).toEqual({ skipped: 'unknown event type' });
  });
});

describe('analyseEvent - priorité a entitlements', () => {
  it('lit is_active et expires_date de l entitlement premium', () => {
    const event: RevenueCatEvent = {
      type: 'RENEWAL',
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
      entitlements: { premium: { is_active: false, expires_date: null } },
    };
    expect(analyseEvent(event)).toEqual({
      isPremium: false,
      expiresAt: null,
      eventAt: null,
    });
  });

  it('remonte l horodatage de event en ISO', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
      event_timestamp_ms: 1767225600000,
    });
    expect(analysis).toMatchObject({ eventAt: '2026-01-01T00:00:00.000Z' });
  });

  it('ignore un horodatage inexploitable sans lever', () => {
    const analysis = analyseEvent({
      type: 'RENEWAL',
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
