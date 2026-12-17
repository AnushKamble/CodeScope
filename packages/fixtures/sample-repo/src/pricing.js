import { roundCents } from './math.js';

export function calculateTotal(items, discountCode) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const discounted = discountCode === 'SAVE10' ? subtotal * 0.9 : subtotal;
  return roundCents(discounted);
}
