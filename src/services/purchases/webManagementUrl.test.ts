import { buildWebManagementUrl } from './webManagementUrl';

const SDK_PORTAL = 'https://billing.revenuecat.com/portal/abc';
const ENV_PORTAL = 'https://billing.stripe.com/p/session/abc';

const setEnvPortal = (value: string | undefined) => {
  process.env.EXPO_PUBLIC_REVENUECAT_WEB_PORTAL_URL = value;
};

describe('buildWebManagementUrl', () => {
  afterEach(() => setEnvPortal(undefined));

  it('privilégie managementURL du customerInfo', () => {
    setEnvPortal(ENV_PORTAL);

    expect(buildWebManagementUrl(SDK_PORTAL)).toBe(SDK_PORTAL);
  });

  it("retombe sur la variable d'environnement si le SDK ne fournit rien", () => {
    setEnvPortal(ENV_PORTAL);

    expect(buildWebManagementUrl(null)).toBe(ENV_PORTAL);
    expect(buildWebManagementUrl(undefined)).toBe(ENV_PORTAL);
  });

  it('refuse tout ce qui ne mène pas à un portail https', () => {
    expect(buildWebManagementUrl(null)).toBeNull();

    expect(buildWebManagementUrl('http://billing.revenuecat.com')).toBeNull();
    expect(buildWebManagementUrl('pas une url')).toBeNull();

    setEnvPortal('http://billing.stripe.com/p/session/abc');
    expect(buildWebManagementUrl(null)).toBeNull();
  });
});
