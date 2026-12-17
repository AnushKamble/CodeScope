import { processCheckout } from '../src/checkout.ts';

export function testCheckout() {
  return processCheckout([{ price: 10, qty: 2 }], 'SAVE10');
}
