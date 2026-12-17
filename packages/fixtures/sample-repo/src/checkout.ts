import { calculateTotal } from './pricing.js';

export function processCheckout(items, discountCode) {
  const total = calculateTotal(items, discountCode);
  return { ok: true, total };
}
