import { describe, expect, it } from 'vitest';
import { deliveryAmountMc } from '../src/campaign/process';

describe('prix de livraison selon la vérification', () => {
  it('plein tarif si une coordonnée est vérifiée ou sans email ; moitié sinon', () => {
    const email = (status: 'valid' | 'unknown' | 'accept_all') => ({
      channel: 'email' as const,
      status,
    });
    const phone = { channel: 'phone' as const, status: 'valid' as const };
    expect(deliveryAmountMc('standard', [email('valid')])).toBe(1000);
    expect(deliveryAmountMc('standard', [email('unknown')])).toBe(500);
    expect(deliveryAmountMc('standard', [email('accept_all')])).toBe(500);
    expect(deliveryAmountMc('standard', [email('unknown'), phone])).toBe(1000);
    expect(deliveryAmountMc('standard', [])).toBe(1000);
    expect(deliveryAmountMc('premium', [email('unknown')])).toBe(2000);
  });
});
