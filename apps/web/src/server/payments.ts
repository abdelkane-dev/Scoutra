import 'server-only';
import { DodoProvider, type PaymentProvider } from '@scoutra/billing';
import { getEnv } from './env';

/**
 * Prestataire de paiement par carte : Dodo Payments si ses deux secrets sont configurés (mode
 * test par défaut), sinon aucun (le webhook répond 404, la vente se fait à la main).
 */
export function getPaymentProvider(): PaymentProvider | null {
  const env = getEnv();
  if (env.SCOUTRA_MODE !== 'saas' || !env.DODO_PAYMENTS_API_KEY || !env.DODO_PAYMENTS_WEBHOOK_KEY)
    return null;
  return new DodoProvider({
    apiKey: env.DODO_PAYMENTS_API_KEY,
    webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY,
    environment: env.DODO_ENVIRONMENT,
    products: {
      plans: {
        research: env.DODO_PRODUCT_RESEARCH,
        pipeline: env.DODO_PRODUCT_PIPELINE,
        api_scale: env.DODO_PRODUCT_API_SCALE,
        api_volume: env.DODO_PRODUCT_API_VOLUME,
      },
      packs: {
        pack_500: env.DODO_PRODUCT_PACK_500,
        pack_2500: env.DODO_PRODUCT_PACK_2500,
        pack_10000: env.DODO_PRODUCT_PACK_10000,
      },
      seatAddons: {
        pipeline: env.DODO_ADDON_SEAT_PIPELINE,
        api_scale: env.DODO_ADDON_SEAT_API_SCALE,
        api_volume: env.DODO_ADDON_SEAT_API_VOLUME,
      },
    },
  });
}
