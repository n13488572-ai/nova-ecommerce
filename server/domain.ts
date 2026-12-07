export type ShippingMethod = 'standard' | 'express';

export type OrderStatus =
  | 'pending'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type PaymentOutcome = 'approved' | 'declined' | 'pending';

export interface PricedCartItem {
  variantId: number;
  unitPriceCents: number;
  quantity: number;
  stockQuantity: number;
}

export interface CouponRecord {
  id: number;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
  expiresAt: string | null;
}

export interface CalculatedTotals {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  freeShippingApplied: boolean;
}

export const FREE_STANDARD_SHIPPING_THRESHOLD_CENTS = 35000; // $350.00
export const STANDARD_SHIPPING_CENTS = 1800; // $18.00
export const EXPRESS_SHIPPING_CENTS = 3500; // $35.00
export const TAX_RATE = 0.08; // 8%

export function formatCurrency(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateVariantStock(
  requestedQty: number,
  availableQty: number,
): { valid: boolean; reason?: string } {
  if (!Number.isInteger(requestedQty) || requestedQty < 1) {
    return { valid: false, reason: 'Quantity must be a positive whole number.' };
  }
  if (requestedQty > 20) {
    return { valid: false, reason: 'Maximum 20 units per variant per order.' };
  }
  if (availableQty <= 0) {
    return { valid: false, reason: 'Selected variant is currently out of stock.' };
  }
  if (requestedQty > availableQty) {
    return {
      valid: false,
      reason: `Only ${availableQty} unit(s) available for the selected size and color.`,
    };
  }
  return { valid: true };
}

export function validateCouponEligibility(
  coupon: CouponRecord | null,
  subtotalCents: number,
  now: Date = new Date(),
): { valid: boolean; reason?: string } {
  if (!coupon) {
    return { valid: false, reason: 'Coupon code was not found.' };
  }
  if (!coupon.isActive) {
    return { valid: false, reason: 'This promotion code is no longer active.' };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now.getTime()) {
    return { valid: false, reason: 'This promotion code has expired.' };
  }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, reason: 'This promotion code has reached its usage limit.' };
  }
  if (subtotalCents < coupon.minOrderCents) {
    return {
      valid: false,
      reason: `Minimum order of ${formatCurrency(coupon.minOrderCents)} required for code ${coupon.code}.`,
    };
  }
  return { valid: true };
}

export function calculateDiscountCents(
  coupon: CouponRecord | null,
  subtotalCents: number,
): number {
  if (!coupon || subtotalCents <= 0) return 0;
  if (coupon.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    return Math.min(subtotalCents, Math.round((subtotalCents * pct) / 100));
  }
  return Math.min(subtotalCents, Math.max(0, coupon.discountValue));
}

export function calculateCartTotals(
  items: PricedCartItem[],
  coupon: CouponRecord | null,
  shippingMethod: ShippingMethod,
): CalculatedTotals {
  const subtotalCents = items.reduce(
    (sum, item) => sum + item.unitPriceCents * item.quantity,
    0,
  );
  const discountCents = calculateDiscountCents(coupon, subtotalCents);
  const discountedSubtotal = Math.max(0, subtotalCents - discountCents);

  let shippingCents = 0;
  let freeShippingApplied = false;
  if (subtotalCents > 0) {
    if (shippingMethod === 'express') {
      shippingCents = EXPRESS_SHIPPING_CENTS;
    } else if (discountedSubtotal >= FREE_STANDARD_SHIPPING_THRESHOLD_CENTS) {
      shippingCents = 0;
      freeShippingApplied = true;
    } else {
      shippingCents = STANDARD_SHIPPING_CENTS;
    }
  }

  const taxCents = Math.round(discountedSubtotal * TAX_RATE);
  const totalCents = discountedSubtotal + shippingCents + taxCents;

  return {
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents,
    totalCents,
    freeShippingApplied,
  };
}

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function canTransitionOrderStatus(
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  isAdminOrStaff: boolean,
): { allowed: boolean; reason?: string } {
  if (currentStatus === nextStatus) {
    return { allowed: true };
  }
  if (!isAdminOrStaff) {
    if (
      nextStatus === 'cancelled' &&
      (currentStatus === 'pending' || currentStatus === 'processing')
    ) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Only orders in pending or processing status may be cancelled.',
    };
  }
  const allowedTargets = ALLOWED_ORDER_TRANSITIONS[currentStatus] ?? [];
  if (!allowedTargets.includes(nextStatus)) {
    return {
      allowed: false,
      reason: `Cannot transition order from "${currentStatus}" to "${nextStatus}".`,
    };
  }
  return { allowed: true };
}

export function validateUploadFile(
  filename: string,
  mimeType: string,
  sizeBytes: number,
): { valid: boolean; reason?: string } {
  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  const lower = filename.toLowerCase().trim();
  const hasAllowedExt = allowedExtensions.some((ext) => lower.endsWith(ext));
  if (!hasAllowedExt || !allowedMimes.includes(mimeType.toLowerCase())) {
    return {
      valid: false,
      reason: 'Only JPEG, PNG, and WebP fashion photography files are permitted.',
    };
  }
  if (sizeBytes <= 0 || sizeBytes > 5 * 1024 * 1024) {
    return {
      valid: false,
      reason: 'Image file size must be between 1 byte and 5 MB.',
    };
  }
  if (lower.includes('..') || lower.includes('/') || lower.includes('\\')) {
    return { valid: false, reason: 'Invalid filename.' };
  }
  return { valid: true };
}
