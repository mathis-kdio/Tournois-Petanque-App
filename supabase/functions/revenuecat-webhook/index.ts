// Edge Function Supabase : webhook RevenueCat.
// Déploiement : supabase functions deploy revenuecat-webhook
//
// Secret : REVENUECAT_WEBHOOK_SECRET (supabase secrets set) doit être reporté
// dans RevenueCat comme header `Authorization: Bearer <valeur>`. Sans secret,
// seuls les events TEST (sans écriture) sont acceptés, tout le reste est refusé.
//
// Invariant amont (docs/plan-revenuecat.md § 0) : les achats sont toujours faits
// par un compte connecté, donc app_user_id = profiles.id = auth.users.id.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const PREMIUM_ENTITLEMENT = 'premium';

// Événements qui rendent l'entitlement actif.
const ACTIVE_TYPES = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'NON_RENEWING_PURCHASE',
]);

// Événements sans effet sur le statut : l'accès reste ouvert jusqu'à la fin de
// la période payée (CANCELLATION, BILLING_ISSUE) ou change simplement
// d'app_user_id (TRANSFER, SUBSCRIBER_ALIAS).
const NEUTRAL_TYPES = new Set([
  'CANCELLATION',
  'BILLING_ISSUE',
  'TRANSFER',
  'SUBSCRIBER_ALIAS',
]);

// EXPIRATION : premium_expires_at fait foi (+ 3 jours de grâce dans
// public.is_premium). REFUND : révocation immédiate, sans grâce.
const REVOKE_TYPES = new Set(['EXPIRATION', 'REFUND']);

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Taille maximale acceptée pour un payload RevenueCat (garde-fou). */
const MAX_BODY_BYTES = 64_000;

/**
 * Comparaison à temps constant : `===` sort au premier caractère différent, ce
 * qui permet de mesurer le secret caractère par caractère.
 */
function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

/**
 * Millisecondes epoch -> ISO 8601. `new Date(x).toISOString()` lève un
 * RangeError sur une valeur non numérique ou hors bornes : un payload malformé
 * ferait alors échouer la fonction en 500, alors qu'il suffit d'ignorer la date.
 */
function toIso(value: unknown): string | undefined {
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

serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }

  // Authentification AVANT de parser le corps : la fonction est publiquement
  // joignable (`verify_jwt = false`), inutile de lui faire allouer un payload
  // anonyme.
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (contentLength > MAX_BODY_BYTES) {
    return json({ error: 'payload too large' }, 413);
  }
  const expectedAuth = `Bearer ${secret ?? ''}`;
  if (
    secret &&
    !timingSafeEqual(req.headers.get('authorization') ?? '', expectedAuth)
  ) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  // Payload v2 : { event }, payload v1 : l'event lui-même.
  const event = body?.event ?? body;
  const type: string | undefined = event?.type;
  const appUserId: string | undefined = event?.app_user_id;

  // L'event TEST du dashboard reste accepté sans secret (aucune écriture) pour
  // pouvoir valider la connectivité.
  if (!secret) {
    if (type === 'TEST') {
      console.warn(
        '[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET absent ou vide : event de test accepté',
      );
      return json({
        received: true,
        type,
        skipped: 'test event',
        secretConfigured: false,
      });
    }
    console.error('[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET manquant');
    return json({ error: 'webhook secret not configured' }, 500);
  }

  if (!type || !appUserId) {
    return json({ received: true, skipped: true });
  }

  // Filet de sécurité, pas un cas nominal : events de test, événement émis avant
  // le logIn, achat hors de l'app. Aucun profil ne peut correspondre, on les
  // ignore (200, sans retry) plutôt que de caster un uuid invalide en boucle.
  if (!UUID_RE.test(appUserId)) {
    return json({ received: true, type, skipped: 'non-uuid app_user_id' });
  }

  // Priorité à l'objet entitlements s'il est présent, sinon au type d'événement.
  // `undefined` = ne pas toucher à la colonne.
  const ent = event?.entitlements?.[PREMIUM_ENTITLEMENT];
  let isPremium: boolean | undefined;
  let expiresAt: string | null | undefined;

  // Event rattaché à d'autres entitlements : ne pas toucher au statut premium.
  const eventEntitlementIds: string[] = Array.isArray(event?.entitlement_ids)
    ? event.entitlement_ids
    : event?.entitlement_id
      ? [event.entitlement_id]
      : [];
  const targetsPremium =
    eventEntitlementIds.length === 0 ||
    eventEntitlementIds.includes(PREMIUM_ENTITLEMENT);

  // Date d'expiration de l'event (ms) -> ISO, si `entitlements` est absent.
  const expirationFromEvent: string | undefined = toIso(
    event?.expiration_at_ms,
  );

  if (!targetsPremium) {
    return json({ received: true, type, skipped: 'other entitlement' });
  }

  if (ent) {
    isPremium = ent.is_active === true;
    expiresAt = ent.expires_date ?? null;
  } else if (ACTIVE_TYPES.has(type)) {
    isPremium = true;
    expiresAt = expirationFromEvent;
  } else if (REVOKE_TYPES.has(type)) {
    // EXPIRATION laisse is_premium à true : c'est la date qui ferme l'accès, et
    // la basculer ici supprimerait les 3 jours de grâce.
    isPremium = type === 'REFUND' ? false : undefined;
    expiresAt = expirationFromEvent;
  } else if (NEUTRAL_TYPES.has(type)) {
    isPremium = undefined;
  } else {
    // Type inconnu (dont TEST) : ne pas casser le miroir existant.
    return json({
      received: true,
      type,
      skipped: 'unknown event type',
      // Diagnostic du bouton « Send test event » : confirme que le secret est vu.
      ...(type === 'TEST' ? { secretConfigured: !!secret } : {}),
    });
  }

  // La RPC ignore un event plus ancien que le dernier appliqué (rejeu, désordre).
  const eventAt: string | null = toIso(event?.event_timestamp_ms) ?? null;

  const { data, error } = await supabase.rpc('apply_revenuecat_event', {
    p_app_user_id: appUserId,
    p_is_premium: isPremium ?? null,
    p_set_expires: expiresAt !== undefined,
    p_expires_at: expiresAt ?? null,
    p_event_at: eventAt,
  });

  if (error) {
    console.error('[revenuecat-webhook] update error', error);
    return json({ error: error.message }, 500);
  }

  return json({
    received: true,
    type,
    isPremium: isPremium ?? null,
    applied: data === true,
  });
});
