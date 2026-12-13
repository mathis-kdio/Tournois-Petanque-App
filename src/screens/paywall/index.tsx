import { revenueCat } from '@/services/purchases/revenuecat';
import AchatIndisponible from './components/AchatIndisponible';
import WebPaywall from './components/WebPaywall';

const Paywall = () => {
  if (!revenueCat.isPurchasesConfigured()) {
    return <AchatIndisponible />;
  }

  return <WebPaywall />;
};

export default Paywall;
