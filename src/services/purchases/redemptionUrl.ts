/** Paramètre qui porte le jeton dans un lien de redemption RevenueCat. */
export const REDEMPTION_TOKEN_PARAM = 'redemption_token';

/**
 * URL de l'app débarrassée du jeton de redemption. Les autres paramètres et le
 * hash sont conservés : le lien de retour peut transporter un deep link.
 */
export function urlWithoutRedemptionToken(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(REDEMPTION_TOKEN_PARAM);
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ''}${url.hash}`;
}
