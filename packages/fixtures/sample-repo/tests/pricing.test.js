import { calculateTotal } from '../src/pricing.js';

export function testPricing() {
  return calculateTotal([{ price: 5, qty: 3 }]);
}
