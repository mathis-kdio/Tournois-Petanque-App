/** Paramètre qui porte le jeton dans un lien de redemption RevenueCat. */
export const REDEMPTION_TOKEN_PARAM = 'redemption_token';

/**
 * Vrai si l'URL porte un jeton de redemption. Une URL invalide n'a rien à
 * nettoyer (seul appelant : `window.location.href`, toujours absolu).
 */
export function hasRedemptionToken(href: string): boolean {
  try {
    return new URL(href).searchParams.has(REDEMPTION_TOKEN_PARAM);
  } catch {
    return false;
  }
}

/**
 * URL de l'app débarrassée du jeton de redemption. Les autres paramètres et le
 * hash sont conservés : le lien de retour peut transporter un deep link.
 */
export function urlWithoutRedemptionToken(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    // Seul appelant actuel : `window.location.href`, toujours absolu. Mieux
    // vaut ne rien nettoyer que casser le rendu sur une entrée invalide.
    return href;
  }
  url.searchParams.delete(REDEMPTION_TOKEN_PARAM);
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ''}${url.hash}`;
}
