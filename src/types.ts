export type UserRole = 'customer' | 'staff' | 'admin';

export interface User {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
  isActive: boolean;
  emailVerified: boolean;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  display_order: number;
  product_count: number;
}

export interface Collection {
  id: number;
  name: string;
  slug: string;
  season: string;
  description: string;
  hero_image: string;
  is_featured: number;
  product_count: number;
}

export interface ProductImage {
  id: number;
  product_id: number;
  image_url: string;
  alt_text: string;
  color_name: string | null;
  sort_order: number;
  is_primary: number;
}

export interface ProductVariant {
  id: number;
  product_id?: number;
  sku: string;
  size: string;
  color_name: string;
  color_hex: string;
  price_override_cents: number | null;
  stock_quantity: number;
  low_stock_threshold?: number;
  is_active?: number;
}

export interface Product {
  id: number;
  name: string;
  slug: string;
  description: string;
  material_care: string;
  base_price_cents: number;
  sale_price_cents: number | null;
  is_featured: number;
  is_new_arrival: number;
  is_active?: number;
  category_id: number;
  category_name: string;
  category_slug: string;
  collection_id: number | null;
  collection_name: string | null;
  collection_slug: string | null;
  primary_image?: string | null;
  total_stock?: number;
  variants?: ProductVariant[];
  images?: ProductImage[];
}

export interface Review {
  id: number;
  rating: number;
  title: string;
  body: string;
  is_verified_purchase: number;
  created_at: string;
  author_name: string;
  status?: 'pending' | 'approved' | 'hidden';
  product_name?: string;
  author_email?: string;
}

export interface CartItem {
  itemId: number;
  variantId: number;
  productId: number;
  productName: string;
  productSlug: string;
  sku: string;
  size: string;
  colorName: string;
  colorHex: string;
  unitPriceCents: number;
  basePriceCents: number;
  quantity: number;
  stockQuantity: number;
  lineTotalCents: number;
  imageUrl: string | null;
}

export interface CartTotals {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  freeShippingApplied: boolean;
}

export interface CouponInfo {
  id: number;
  code: string;
  description?: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
}

export interface CartPayload {
  items: CartItem[];
  itemCount: number;
  totals: CartTotals;
  coupon: CouponInfo | null;
  couponError?: string | null;
}

export interface Address {
  id: number;
  label: string;
  recipient_name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  phone: string;
  is_default: number;
}

export interface OrderItem {
  id: number;
  product_id: number | null;
  variant_id: number | null;
  product_name_snapshot: string;
  sku_snapshot: string;
  size_snapshot: string;
  color_snapshot: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface OrderPayment {
  transaction_ref: string;
  mode: string;
  outcome: 'approved' | 'declined' | 'pending';
  status_message: string;
  created_at: string;
}

export interface Order {
  id: number;
  order_number: string;
  customer_email: string;
  customer_name: string;
  shipping_address_json?: string;
  shipping_method: 'standard' | 'express';
  shipping_cents: number;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  coupon_code: string | null;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  payment_status: 'pending' | 'paid' | 'failed' | 'refunded';
  is_sample_data: number;
  created_at: string;
  items?: OrderItem[];
  payment?: OrderPayment | null;
  item_count?: number;
}

export interface WishlistItem {
  wishlist_item_id: number;
  product_id: number;
  name: string;
  slug: string;
  base_price_cents: number;
  sale_price_cents: number | null;
  is_new_arrival: number;
  category_name: string;
  primary_image: string | null;
  total_stock: number;
}

export function formatPrice(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
