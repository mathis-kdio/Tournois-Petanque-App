/**
 * URL de gestion de l'abonnement sur web.
 *
 * Le `customerInfo` du SDK expose `managementURL` : sur web, RevenueCat
 * Billing y met le portail de facturation (Stripe). La variable
 * `EXPO_PUBLIC_REVENUECAT_WEB_PORTAL_URL` sert de secours quand le SDK ne la
 * fournit pas (abonnement pris avant la mise en place du portail,
 * customerInfo incomplet).
 *
 * Seules les URL `https:` sont acceptées : un lien de gestion mène au paiement.
 */
export function buildWebManagementUrl(
  managementUrl: string | null | undefined,
): string | null {
  const candidate =
    managementUrl || process.env.EXPO_PUBLIC_REVENUECAT_WEB_PORTAL_URL;
  if (!candidate) {
    return null;
  }
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}
