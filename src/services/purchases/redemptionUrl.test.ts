import {
  hasRedemptionToken,
  REDEMPTION_TOKEN_PARAM,
  urlWithoutRedemptionToken,
} from './redemptionUrl';

describe('hasRedemptionToken', () => {
  it('détecte le jeton, seul ou accompagné', () => {
    expect(
      hasRedemptionToken(`https://app.test/?${REDEMPTION_TOKEN_PARAM}=abc`),
    ).toBe(true);
    expect(
      hasRedemptionToken(
        `https://app.test/paywall?a=1&${REDEMPTION_TOKEN_PARAM}=abc#top`,
      ),
    ).toBe(true);
  });

  it('ne signale rien sans jeton ou sur une entrée invalide', () => {
    expect(hasRedemptionToken('https://app.test/paywall?a=1')).toBe(false);
    expect(hasRedemptionToken('::::')).toBe(false);
  });
});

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
