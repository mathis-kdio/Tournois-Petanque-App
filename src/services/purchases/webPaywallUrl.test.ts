import { buildWebPaywallUrl } from './webPaywallUrl';

const USER_ID = 'c0a8014e-1111-4a2b-9c3d-0123456789ab';
const PAYWALL_URL = 'https://pay.rev.cat/abc123';

const setPaywallUrl = (value: string | undefined) => {
  process.env.EXPO_PUBLIC_REVENUECAT_WEB_PAYWALL_URL = value;
};

describe('buildWebPaywallUrl', () => {
  afterEach(() => setPaywallUrl(undefined));

  it("rattache l'achat au compte connecté", () => {
    setPaywallUrl(PAYWALL_URL);

    expect(buildWebPaywallUrl(USER_ID)).toBe(
      `${PAYWALL_URL}?app_user_id=${USER_ID}`,
    );
  });

  it('préserve les paramètres déjà présents dans le lien du dashboard', () => {
    setPaywallUrl(`${PAYWALL_URL}?lang=fr`);

    const params = new URL(buildWebPaywallUrl(USER_ID) as string).searchParams;

    expect(params.get('lang')).toBe('fr');
    expect(params.get('app_user_id')).toBe(USER_ID);
  });

  it('accepte un lien qui porte déjà un app_user_id (dernier gagne)', () => {
    setPaywallUrl(`${PAYWALL_URL}?app_user_id=ancien`);

    const params = new URL(buildWebPaywallUrl(USER_ID) as string).searchParams;

    expect(params.getAll('app_user_id')).toEqual([USER_ID]);
  });

  it('refuse tout ce qui ne permet pas de rattacher un achat', () => {
    setPaywallUrl(PAYWALL_URL);
    expect(buildWebPaywallUrl(undefined)).toBeNull(); // pas de compte

    setPaywallUrl(undefined);
    expect(buildWebPaywallUrl(USER_ID)).toBeNull(); // variable absente

    setPaywallUrl('');
    expect(buildWebPaywallUrl(USER_ID)).toBeNull(); // variable vide

    setPaywallUrl('http://pay.rev.cat/abc123');
    expect(buildWebPaywallUrl(USER_ID)).toBeNull(); // pas https

    setPaywallUrl('pas une url');
    expect(buildWebPaywallUrl(USER_ID)).toBeNull(); // illisible
  });
});
