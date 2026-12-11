import { isPurchasesConfigured } from '@/services/purchases/revenuecat';
import WebPaywall from './components/WebPaywall';
import AchatIndisponible from './components/AchatIndisponible';

const Paywall = () => {
  if (!isPurchasesConfigured()) {
    return <AchatIndisponible />;
  }

  return <WebPaywall />;
};

export default Paywall;
