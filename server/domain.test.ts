import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateDiscountCents,
  canTransitionOrderStatus,
  formatCurrency,
  sanitizeSlug,
  validateCouponEligibility,
  validateUploadFile,
  validateVariantStock,
} from './domain.ts';
import { TestModePaymentService } from './payment.ts';

test('formatCurrency formats cents to USD string', () => {
  assert.equal(formatCurrency(89000), '$890.00');
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatCurrency(19550), '$195.50');
});

test('sanitizeSlug normalizes fashion product titles', () => {
  assert.equal(sanitizeSlug('Atelier Double-Faced Overcoat!'), 'atelier-double-faced-overcoat');
  assert.equal(sanitizeSlug('  Autumn / Winter 2026  '), 'autumn-winter-2026');
});

test('validateVariantStock blocks invalid quantities and overselling', () => {
  assert.equal(validateVariantStock(2, 5).valid, true);
  assert.equal(validateVariantStock(0, 5).valid, false);
  assert.equal(validateVariantStock(6, 5).valid, false);
  assert.equal(validateVariantStock(1, 0).valid, false);
  assert.equal(validateVariantStock(21, 50).valid, false);
});

test('validateCouponEligibility enforces minimum spend, active flag, expiry, and usage caps', () => {
  const activeCoupon = {
    id: 1,
    code: 'NOVA15',
    discountType: 'percent' as const,
    discountValue: 15,
    minOrderCents: 20000,
    maxUses: 10,
    usedCount: 2,
    isActive: true,
    expiresAt: null,
  };
  assert.equal(validateCouponEligibility(activeCoupon, 25000).valid, true);
  assert.equal(validateCouponEligibility(activeCoupon, 15000).valid, false);
  assert.equal(
    validateCouponEligibility({ ...activeCoupon, isActive: false }, 30000).valid,
    false,
  );
  assert.equal(
    validateCouponEligibility({ ...activeCoupon, usedCount: 10 }, 30000).valid,
    false,
  );
  assert.equal(
    validateCouponEligibility(
      { ...activeCoupon, expiresAt: '2020-01-01T00:00:00Z' },
      30000,
      new Date('2026-12-07T00:00:00Z'),
    ).valid,
    false,
  );
});

test('calculateCartTotals computes discount, free shipping threshold, tax, and total', () => {
  const items = [{ variantId: 1, unitPriceCents: 20000, quantity: 2, stockQuantity: 5 }]; // $400
  const percentCoupon = {
    id: 1,
    code: 'NOVA15',
    discountType: 'percent' as const,
    discountValue: 15,
    minOrderCents: 20000,
    maxUses: null,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
  };
  // Discount: 15% of 40000 = 6000; Discounted = 34000 (< 35000 threshold -> standard shipping 1800)
  // Tax: 8% of 34000 = 2720; Total = 34000 + 1800 + 2720 = 38520
  const totals = calculateCartTotals(items, percentCoupon, 'standard');
  assert.equal(totals.subtotalCents, 40000);
  assert.equal(totals.discountCents, 6000);
  assert.equal(totals.shippingCents, 1800);
  assert.equal(totals.freeShippingApplied, false);
  assert.equal(totals.taxCents, 2720);
  assert.equal(totals.totalCents, 38520);

  // Without coupon ($400 >= $350 threshold -> free standard shipping)
  const freeTotals = calculateCartTotals(items, null, 'standard');
  assert.equal(freeTotals.shippingCents, 0);
  assert.equal(freeTotals.freeShippingApplied, true);
});

test('calculateDiscountCents caps fixed discounts at subtotal', () => {
  const fixedCoupon = {
    id: 2,
    code: 'ATELIER50',
    discountType: 'fixed' as const,
    discountValue: 5000,
    minOrderCents: 0,
    maxUses: null,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
  };
  assert.equal(calculateDiscountCents(fixedCoupon, 3000), 3000);
});

test('canTransitionOrderStatus enforces customer and admin state machine', () => {
  assert.equal(canTransitionOrderStatus('pending', 'cancelled', false).allowed, true);
  assert.equal(canTransitionOrderStatus('processing', 'cancelled', false).allowed, true);
  assert.equal(canTransitionOrderStatus('shipped', 'cancelled', false).allowed, false);
  assert.equal(canTransitionOrderStatus('delivered', 'cancelled', true).allowed, false);
  assert.equal(canTransitionOrderStatus('processing', 'shipped', true).allowed, true);
});

test('validateUploadFile rejects non-image extensions and oversized files', () => {
  assert.equal(validateUploadFile('lookbook.jpg', 'image/jpeg', 120000).valid, true);
  assert.equal(validateUploadFile('../hack.png', 'image/png', 1000).valid, false);
  assert.equal(validateUploadFile('script.html', 'text/html', 1000).valid, false);
  assert.equal(validateUploadFile('huge.png', 'image/png', 9 * 1024 * 1024).valid, false);
});

test('TestModePaymentService simulates approved, declined, and pending outcomes', () => {
  const gateway = new TestModePaymentService();
  const approved = gateway.processPayment({
    orderNumber: 'NV-TEST-1',
    amountCents: 25000,
    currency: 'USD',
    simulatedOutcome: 'approved',
  });
  assert.equal(approved.mode, 'TEST_MODE');
  assert.equal(approved.paymentStatus, 'paid');
  assert.equal(approved.orderStatus, 'processing');

  const declined = gateway.processPayment({
    orderNumber: 'NV-TEST-2',
    amountCents: 25000,
    currency: 'USD',
    simulatedOutcome: 'declined',
  });
  assert.equal(declined.paymentStatus, 'failed');
  assert.equal(declined.orderStatus, 'cancelled');

  const pending = gateway.processPayment({
    orderNumber: 'NV-TEST-3',
    amountCents: 25000,
    currency: 'USD',
    simulatedOutcome: 'pending',
  });
  assert.equal(pending.paymentStatus, 'pending');
  assert.equal(pending.orderStatus, 'pending');
});
