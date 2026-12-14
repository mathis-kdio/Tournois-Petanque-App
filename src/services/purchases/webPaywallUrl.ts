export function buildWebPaywallUrl(userId: string | undefined): string | null {
  const paywallUrl = process.env.EXPO_PUBLIC_REVENUECAT_WEB_PAYWALL_URL;
  if (!paywallUrl || !userId) {
    return null;
  }
  try {
    const url = new URL(paywallUrl);
    if (url.protocol !== 'https:') {
      return null;
    }
    url.searchParams.set('app_user_id', userId);
    return url.toString();
  } catch {
    return null;
  }
}
