// Interprétation pure d'un event RevenueCat.
//
// Ce module n'utilise ni `Deno`, ni réseau, ni horloge : il est importé par la
// fonction Edge (`index.ts`) et testé directement en Jest.

export const PREMIUM_ENTITLEMENT = 'premium';

/** Événements qui rendent l'entitlement actif. */
export const ACTIVE_TYPES = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'NON_RENEWING_PURCHASE',
]);

// Événements sans effet sur le statut : l'accès reste ouvert jusqu'à la fin de
// la période payée (CANCELLATION, BILLING_ISSUE) ou change simplement
// d'app_user_id (TRANSFER, SUBSCRIBER_ALIAS).
export const NEUTRAL_TYPES = new Set([
  'CANCELLATION',
  'BILLING_ISSUE',
  'TRANSFER',
  'SUBSCRIBER_ALIAS',
]);

// EXPIRATION : premium_expires_at fait foi (+ 3 jours de grâce dans
// public.is_premium). REFUND : révocation immédiate, sans grâce.
export const REVOKE_TYPES = new Set(['EXPIRATION', 'REFUND']);

export type RevenueCatEntitlement = {
  is_active?: boolean;
  expires_date?: string | null;
};

/** Sous-ensemble du payload webhook réellement lu par la fonction. */
export type RevenueCatEvent = {
  type?: string;
  app_user_id?: string;
  /** `'SANDBOX'` | `'PRODUCTION'` dans les payloads réels. */
  environment?: string | null;
  event_timestamp_ms?: number | string | null;
  expiration_at_ms?: number | string | null;
  entitlement_id?: string | null;
  entitlement_ids?: string[] | null;
  entitlements?: Record<string, RevenueCatEntitlement | null> | null;
};

/** Colonnes à écrire : `undefined` = ne pas toucher à la colonne. */
export type EventEffect = {
  /** `undefined` : le statut premium reste inchangé. */
  isPremium: boolean | undefined;
  /** `undefined` : `premium_expires_at` reste inchangé ; `null` : l'effacer. */
  expiresAt: string | null | undefined;
  /** Horodatage de l'event, `null` si absent ou inexploitable. */
  eventAt: string | null;
};

/** Event à ignorer, avec la raison renvoyée au dashboard RevenueCat. */
export type IgnoredEvent = { skipped: string };

export type EventAnalysis = EventEffect | IgnoredEvent;

export function isIgnored(analysis: EventAnalysis): analysis is IgnoredEvent {
  return 'skipped' in analysis;
}

/**
 * Millisecondes epoch -> ISO 8601. `new Date(x).toISOString()` lève un
 * RangeError sur une valeur non numérique ou hors bornes : un payload malformé
 * ferait alors échouer la fonction en 500, alors qu'il suffit d'ignorer la date.
 */
export function toIso(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }
  const ms = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(ms) || ms <= 0) {
    return undefined;
  }
  const date = new Date(ms);
  const time = date.getTime();
  return Number.isNaN(time) ? undefined : date.toISOString();
}

/**
 * Comparaison à temps constant : `===` sort au premier caractère différent, ce
 * qui permet de mesurer le secret caractère par caractère.
 *
 * La longueur n'est pas comparée avant la boucle (`if (a.length !== b.length)
 * return false`) : un retour anticipé rendrait le coût dépendant de la taille
 * fournie par l'attaquant. La boucle court sur la longueur maximale, l'octet
 * manquant valant 0, et l'écart de longueur entre dans `diff`. Le coût est donc
 * constant à longueur d'entrée fixée et borné par celle du secret (~60 octets
 * pour un header `Bearer <secret>`) : un corps démesuré est de toute façon
 * refusé en amont par la garde de taille.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const len = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < len; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/** Identifiants d'entitlements visés par l'event (v1 : un seul, v2 : liste). */
function eventEntitlementIds(event: RevenueCatEvent): string[] {
  if (Array.isArray(event.entitlement_ids)) {
    return event.entitlement_ids;
  }
  return event.entitlement_id ? [event.entitlement_id] : [];
}

/** Options d'analyse dépendant du compte visé. */
export type EventOptions = {
  /**
   * Autorise un événement SANDBOX : réservé aux comptes marqués
   * `profiles.is_tester` (migration 0007), le handler le vérifie en base.
   */
  allowSandbox?: boolean;
};

/**
 * Traduit un event en écriture de colonnes, ou en event à ignorer.
 *
 * Priorité à l'objet `entitlements` s'il est présent, sinon au type d'événement.
 */
export function analyseEvent(
  event: RevenueCatEvent | undefined,
  options: EventOptions = {},
): EventAnalysis {
  // Garde d'environnement, avant tout le reste : un achat sandbox (recette
  // TestFlight, testeurs internes) ne doit jamais accorder le premium réel.
  // Seule exception : un compte explicitement marqué comme testeur, pour qui
  // le statut sandbox est justement ce qu'on veut valider. Le champ est absent
  // des payloads de test : la garde est alors inerte, et un payload réel qui
  // l'omettrait est traité comme la production (comportement antérieur).
  if (event?.environment && event.environment !== 'PRODUCTION') {
    const sandboxAllowed =
      options.allowSandbox === true && event.environment === 'SANDBOX';
    if (!sandboxAllowed) {
      return { skipped: 'environment ' + event.environment };
    }
  }

  const eventAt = toIso(event?.event_timestamp_ms) ?? null;

  // Fail-closed : un payload qui ne cite pas l'entitlement premium ne l'accorde
  // pas. Accorder le premium à un event sans identifiant (fail-open) suffisait à
  // débloquer l'abonnement avec n'importe quel event bien authentifié.
  //
  // Le risque d'un event qui omettrait `entitlement_ids` en portant quand même
  // un objet `entitlements` est limité : la priorité donnée à `entitlements`
  // ci-dessous ne s'applique qu'après ce filtre, et les payloads v2 de
  // RevenueCat renseignent toujours l'un ou l'autre.
  const ids = event ? eventEntitlementIds(event) : [];
  if (!ids.includes(PREMIUM_ENTITLEMENT)) {
    return { skipped: 'other entitlement' };
  }

  const type = event?.type ?? '';
  const expirationFromEvent = toIso(event?.expiration_at_ms);
  const ent = event?.entitlements?.[PREMIUM_ENTITLEMENT];

  // `is_active` est optionnel dans le type et absent de certains payloads
  // réels : ne conclure que s'il est explicitement présent. Sinon on retombe
  // sur le mapping par type — un RENEWAL portant `entitlements` sans
  // `is_active` ne doit pas révoquer un abonné qui paie.
  if (typeof ent?.is_active === 'boolean') {
    return {
      isPremium: ent.is_active,
      expiresAt: ent.expires_date ?? null,
      eventAt,
    };
  }

  // L'entitlement peut porter la date d'expiration sans trancher l'activité :
  // elle prime alors sur `expiration_at_ms`.
  const expiresAt = ent?.expires_date ?? expirationFromEvent;

  if (ACTIVE_TYPES.has(type)) {
    return { isPremium: true, expiresAt, eventAt };
  }

  if (REVOKE_TYPES.has(type)) {
    // EXPIRATION laisse is_premium à true : c'est la date qui ferme l'accès, et
    // la basculer ici supprimerait les 3 jours de grâce.
    return {
      isPremium: type === 'REFUND' ? false : undefined,
      expiresAt,
      eventAt,
    };
  }

  if (NEUTRAL_TYPES.has(type)) {
    return { isPremium: undefined, expiresAt: undefined, eventAt };
  }

  // Type inconnu (dont TEST) : ne pas casser le miroir existant.
  return { skipped: 'unknown event type' };
}
