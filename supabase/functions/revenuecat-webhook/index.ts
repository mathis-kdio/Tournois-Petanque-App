// Edge Function Supabase : webhook RevenueCat
// Déploiement : supabase functions deploy revenuecat-webhook
//
// Secret : REVENUECAT_WEBHOOK_SECRET obligatoire, à définir via
// `supabase secrets set REVENUECAT_WEBHOOK_SECRET=<valeur>` et à reporter dans
// RevenueCat (header `Authorization: Bearer <valeur>` du webhook).
// Sans secret configuré, seuls les events de test (type TEST, aucune écriture
// en base) sont acceptés ; tout le reste est refusé (500).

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

// Événements qui ne changent PAS le statut : l'utilisateur reste premium
// jusqu'à la fin de la période payée.
// - CANCELLATION : désabonnement, effectif à la date d'expiration (EXPIRATION) ;
// - BILLING_ISSUE : période de grâce, l'accès est conservé ;
// - TRANSFER / SUBSCRIBER_ALIAS : changement d'app_user_id, sans impact direct.
const NEUTRAL_TYPES = new Set([
  'CANCELLATION',
  'BILLING_ISSUE',
  'TRANSFER',
  'SUBSCRIBER_ALIAS',
]);

// Événements qui révoquent l'accès immédiatement.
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

serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  // Le payload RevenueCat contient l'objet `event` (v2) ou est l'event (v1)
  const event = body?.event ?? body;
  const type: string | undefined = event?.type;
  const appUserId: string | undefined = event?.app_user_id;

  // Secret partagé obligatoire. Seul l'event de test du dashboard RevenueCat
  // (qui n'écrit rien en base) reste accepté sans secret, pour permettre de
  // valider la connectivité.
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  if (secret) {
    const auth = req.headers.get('authorization') ?? '';
    if (auth !== `Bearer ${secret}`) {
      return json({ error: 'unauthorized' }, 401);
    }
  } else if (type === 'TEST') {
    console.warn(
      '[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET absent ou vide : event de test accepté',
    );
    return json({
      received: true,
      type,
      skipped: 'test event',
      secretConfigured: false,
    });
  } else {
    console.error('[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET manquant');
    return json({ error: 'webhook secret not configured' }, 500);
  }

  if (!type || !appUserId) {
    return json({ received: true, skipped: true });
  }

  // L'app_user_id devient la clé primaire uuid de profiles : tout autre format
  // (anonyme, email) ferait échouer la requête SQL en boucle de retry.
  if (!UUID_RE.test(appUserId)) {
    return json({ received: true, type, skipped: 'non-uuid app_user_id' });
  }

  // Statut premium : priorité à l'objet entitlements s'il est présent, sinon
  // au type d'événement. `undefined` = ne pas toucher à la colonne.
  const ent = event?.entitlements?.[PREMIUM_ENTITLEMENT];
  let isPremium: boolean | undefined;
  let expiresAt: string | null | undefined;

  // Event rattaché explicitement à un/des entitlement(s) : on ne traite que
  // ceux qui concernent "premium" (évite de basculer le statut pour un autre
  // entitlement si l'app en ajoute un jour).
  const eventEntitlementIds: string[] = Array.isArray(event?.entitlement_ids)
    ? event.entitlement_ids
    : event?.entitlement_id
      ? [event.entitlement_id]
      : [];
  const targetsPremium =
    eventEntitlementIds.length === 0 ||
    eventEntitlementIds.includes(PREMIUM_ENTITLEMENT);

  // Date d'expiration de l'event (ms) -> ISO, si l'objet entitlements est absent.
  const expirationFromEvent: string | undefined = event?.expiration_at_ms
    ? new Date(event.expiration_at_ms).toISOString()
    : undefined;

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
    isPremium = false;
    expiresAt = expirationFromEvent;
  } else if (NEUTRAL_TYPES.has(type)) {
    isPremium = undefined;
  } else {
    // Type inconnu (dont TEST) : ne pas casser le miroir existant.
    return json({
      received: true,
      type,
      skipped: 'unknown event type',
      // Diagnostic pour le bouton "Send test event" de RevenueCat : confirme
      // que la fonction voit bien le secret partagé.
      ...(type === 'TEST' ? { secretConfigured: !!secret } : {}),
    });
  }

  // Anti-rejeu : la RPC ignore l'event si un event plus récent a déjà été
  // appliqué (RevenueCat peut rejouer ou livrer dans le désordre).
  const eventAt: string | null = event?.event_timestamp_ms
    ? new Date(event.event_timestamp_ms).toISOString()
    : null;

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
