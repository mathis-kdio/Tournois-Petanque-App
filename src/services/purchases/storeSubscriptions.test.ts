import { Linking, Platform } from 'react-native';
import {
  STORE_SUBSCRIPTIONS_URL,
  openStoreSubscriptions,
  storeSubscriptionsUrl,
} from './storeSubscriptions';

describe('storeSubscriptionsUrl', () => {
  it('renvoie le portail Apple sur iOS', () => {
    expect(storeSubscriptionsUrl('ios')).toBe(
      'https://apps.apple.com/account/subscriptions',
    );
  });

  it('renvoie le portail Google Play sur Android', () => {
    expect(storeSubscriptionsUrl('android')).toBe(
      'https://play.google.com/store/account/subscriptions',
    );
  });

  it("renvoie null quand la plateforme n'a pas de store", () => {
    expect(storeSubscriptionsUrl('web')).toBeNull();
    expect(storeSubscriptionsUrl('windows')).toBeNull();
  });
});

describe('openStoreSubscriptions', () => {
  const originalOS = Platform.OS;
  let openURL: jest.SpyInstance;

  beforeEach(() => {
    // `mockReset` : l'historique d'appels doit repartir de zéro entre deux
    // tests, quel que soit le mock rendu par `jest.spyOn` sur `Linking.openURL`.
    openURL = jest.spyOn(Linking, 'openURL').mockReset();
    openURL.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    (Platform as any).OS = originalOS;
  });

  it('ouvre le portail du store courant', () => {
    (Platform as any).OS = 'android';

    openStoreSubscriptions();

    expect(openURL).toHaveBeenCalledWith(STORE_SUBSCRIPTIONS_URL.android);
  });

  it('suit la plateforme iOS', () => {
    (Platform as any).OS = 'ios';

    openStoreSubscriptions();

    expect(openURL).toHaveBeenCalledWith(STORE_SUBSCRIPTIONS_URL.ios);
  });

  it('ne fait rien sans store (web)', () => {
    (Platform as any).OS = 'web';

    openStoreSubscriptions();

    expect(openURL).not.toHaveBeenCalled();
  });

  it("avale un échec d'ouverture sans rejet non géré", async () => {
    (Platform as any).OS = 'ios';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    openURL.mockRejectedValue(new Error('no handler'));

    openStoreSubscriptions();
    await Promise.resolve();
    await Promise.resolve();

    expect(warn).toHaveBeenCalled();
  });
});
