import {
  REDEMPTION_TOKEN_PARAM,
  urlWithoutRedemptionToken,
} from './redemptionUrl';

describe('urlWithoutRedemptionToken', () => {
  it('retire le jeton en conservant les autres paramètres et le hash', () => {
    expect(
      urlWithoutRedemptionToken(
        `https://app.test/compte?${REDEMPTION_TOKEN_PARAM}=abc&onglet=abo#top`,
      ),
    ).toBe('/compte?onglet=abo#top');
  });

  it('retire le jeton quand il est le seul paramètre', () => {
    expect(
      urlWithoutRedemptionToken(
        `https://app.test/?${REDEMPTION_TOKEN_PARAM}=abc`,
      ),
    ).toBe('/');
  });

  it("laisse l'URL intacte sans jeton de redemption", () => {
    expect(urlWithoutRedemptionToken('https://app.test/paywall')).toBe(
      '/paywall',
    );
    expect(urlWithoutRedemptionToken('https://app.test/?a=1')).toBe('/?a=1');
  });

  it('renvoie une URL relative inchangée sans jeter', () => {
    expect(
      urlWithoutRedemptionToken(`/compte?${REDEMPTION_TOKEN_PARAM}=abc`),
    ).toBe(`/compte?${REDEMPTION_TOKEN_PARAM}=abc`);
  });

  it('renvoie une entrée invalide inchangée sans jeter', () => {
    expect(urlWithoutRedemptionToken('::::')).toBe('::::');
  });
});
