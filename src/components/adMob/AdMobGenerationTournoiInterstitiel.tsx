// Cas web => voir AdMobGenerationTournoiInterstitiel.native.tsx pour android et ios
export const initInterstitial = async (): Promise<boolean> => {
  return false;
};

export const showInterstitialAd = () => {
  return;
};

export const onAdLoaded = (callback: () => void): (() => void) => {
  return () => {
    /* rien à désabonner sur web */
  };
};

export const onAdError = (callback: (error: Error) => void): (() => void) => {
  return () => {
    /* rien à désabonner sur web */
  };
};

export const onAdClosed = (callback: () => void): (() => void) => {
  return () => {
    /* rien à désabonner sur web */
  };
};
