// Edge Function Supabase : webhook RevenueCat
// Déploiement : supabase functions deploy revenuecat-webhook
//
// Secrets requis : REVENUECAT_WEBHOOK_SECRET (obligatoire, à reporter dans
// l'URL de webhook RevenueCat via le header Authorization: Bearer <secret>).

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

serve(async (req) => {
  // Secret partagé obligatoire : sans lui, l'endpoint accepterait n'importe
  // quel POST capable de modifier le statut premium d'un profil.
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  if (!secret) {
    console.error('[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET manquant');
    return json({ error: 'webhook secret not configured' }, 500);
  }
  const auth = req.headers.get('authorization') ?? '';
  if (auth !== `Bearer ${secret}`) {
    return json({ error: 'unauthorized' }, 401);
  }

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

  if (!type || !appUserId) {
    return json({ received: true, skipped: true });
  }

  // Statut premium : priorité à l'objet entitlements s'il est présent, sinon
  // au type d'événement. `undefined` = ne pas toucher à la colonne.
  const ent = event?.entitlements?.[PREMIUM_ENTITLEMENT];
  let isPremium: boolean | undefined;
  let expiresAt: string | null | undefined;

  if (ent) {
    isPremium = ent.is_active === true;
    expiresAt = ent.expires_date ?? null;
  } else if (ACTIVE_TYPES.has(type)) {
    isPremium = true;
  } else if (REVOKE_TYPES.has(type)) {
    isPremium = false;
  } else if (NEUTRAL_TYPES.has(type)) {
    isPremium = undefined;
  } else {
    // Type inconnu : ne pas casser le miroir existant.
    return json({ received: true, type, skipped: 'unknown event type' });
  }

  const update: Record<string, unknown> = {
    revenuecat_app_user_id: appUserId,
  };
  if (isPremium !== undefined) {
    update.is_premium = isPremium;
  }
  if (expiresAt !== undefined) {
    update.premium_expires_at = expiresAt;
  }

  const { error } = await supabase
    .from('profiles')
    .update(update)
    .eq('id', appUserId);

  if (error) {
    console.error('[revenuecat-webhook] update error', error);
    return json({ error: error.message }, 500);
  }

  return json({ received: true, type, isPremium: isPremium ?? null });
});
