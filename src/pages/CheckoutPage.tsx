import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { useStore } from '../context/StoreContext';
import {
  type Address,
  type CartPayload,
  type Order,
  type OrderItem,
  type OrderPayment,
  formatPrice,
} from '../types';

export function CheckoutPage() {
  const { user, cart, refreshCart, navigate, notify } = useStore();

  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');

  const [recipientName, setRecipientName] = useState(user?.fullName || '');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('United States');
  const [phone, setPhone] = useState(user?.phone || '');

  const [shippingMethod, setShippingMethod] = useState<'standard' | 'express'>(
    'standard',
  );
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [previewCart, setPreviewCart] = useState<CartPayload>(cart);
  const [couponError, setCouponError] = useState('');

  const [simulatedOutcome, setSimulatedOutcome] = useState<
    'approved' | 'declined' | 'pending'
  >('approved');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  const [confirmedOrder, setConfirmedOrder] = useState<{
    order: Order;
    items: OrderItem[];
    payment: OrderPayment;
  } | null>(null);

  useEffect(() => {
    setPreviewCart(cart);
  }, [cart]);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.fullName);
      setCustomerEmail((prev) => prev || user.email);
      setRecipientName((prev) => prev || user.fullName);
      setPhone((prev) => prev || user.phone);
      apiRequest<{ addresses: Address[] }>('/api/auth/addresses')
        .then((res) => {
          setSavedAddresses(res.addresses);
          const def =
            res.addresses.find((a) => a.is_default === 1) || res.addresses[0];
          if (def && !line1) {
            setRecipientName(def.recipient_name);
            setLine1(def.line1);
            setLine2(def.line2);
            setCity(def.city);
            setStateRegion(def.state);
            setPostalCode(def.postal_code);
            setCountry(def.country);
            setPhone(def.phone);
          }
        })
        .catch(() => {});
    }
  }, [user]);

  const recalculatePreview = async (
    code: string,
    method: 'standard' | 'express',
  ) => {
    setCouponError('');
    try {
      const qs = new URLSearchParams({ shipping: method });
      if (code.trim()) qs.set('coupon', code.trim());
      const res = await apiRequest<CartPayload>(`/api/cart?${qs.toString()}`);
      setPreviewCart(res);
      if (code.trim() && res.couponError) {
        setCouponError(res.couponError);
        setAppliedCouponCode('');
      } else if (code.trim() && res.coupon) {
        setAppliedCouponCode(res.coupon.code);
        notify(`Promotion ${res.coupon.code} applied.`, 'success');
      }
    } catch {
      // Ignore transient error
    }
  };

  const handleShippingChange = (method: 'standard' | 'express') => {
    setShippingMethod(method);
    void recalculatePreview(appliedCouponCode, method);
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await recalculatePreview(couponInput, shippingMethod);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    setSubmitting(true);

    try {
      const res = await apiRequest<{
        order: Order;
        items: OrderItem[];
        payment: OrderPayment;
      }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          customerName,
          customerEmail,
          shippingAddress: {
            recipientName,
            line1,
            line2,
            city,
            state: stateRegion,
            postalCode,
            country,
            phone,
          },
          shippingMethod,
          couponCode: appliedCouponCode || undefined,
          simulatedOutcome,
        }),
      });
      setConfirmedOrder(res);
      await refreshCart();
      notify(`Order ${res.order.order_number} confirmed.`, 'success');
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Unable to process checkout.';
      setCheckoutError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedOrder) {
    const { order, items, payment } = confirmedOrder;
    return (
      <main className="max-w-3xl mx-auto px-6 py-16">
        <div className="border border-zinc-200 bg-white p-8 sm:p-10 space-y-8">
          <div className="flex items-start gap-4 pb-6 border-b border-zinc-200">
            <CheckCircle2 className="w-7 h-7 text-[#111111] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs uppercase tracking-widest text-zinc-500">
                Order {order.order_number} ·{' '}
                {order.payment_status === 'paid'
                  ? 'Paid (Test Mode)'
                  : 'Pending Verification (Test Mode)'}
              </p>
              <h1 className="mt-1 font-display text-3xl sm:text-4xl font-medium text-[#111111]">
                Thank you, {order.customer_name}
              </h1>
              <p className="mt-2 text-sm text-zinc-600">
                {payment.status_message}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div>
              <span className="text-zinc-500 block">Transaction Reference</span>
              <span className="mt-1 font-mono text-[#111111] block">
                {payment.transaction_ref}
              </span>
            </div>
            <div>
              <span className="text-zinc-500 block">Order Status</span>
              <span className="mt-1 font-medium uppercase text-[#111111] block">
                {order.status} · {order.shipping_method} shipping
              </span>
            </div>
          </div>

          <div className="border-t border-b border-zinc-200 divide-y divide-zinc-200">
            {items.map((item) => (
              <div
                key={item.id}
                className="py-4 flex items-center justify-between gap-4 text-sm"
              >
                <div>
                  <p className="font-medium text-[#111111]">
                    {item.product_name_snapshot}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {item.color_snapshot} · Size {item.size_snapshot} · Qty{' '}
                    {item.quantity} ·{' '}
                    <span className="font-mono">{item.sku_snapshot}</span>
                  </p>
                </div>
                <span className="font-medium tabular-nums">
                  {formatPrice(item.line_total_cents)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2 text-sm">
            <div className="flex justify-between text-zinc-600">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatPrice(order.subtotal_cents)}</span>
            </div>
            {order.discount_cents > 0 && (
              <div className="flex justify-between text-[#111111]">
                <span>Promotion ({order.coupon_code})</span>
                <span className="tabular-nums">
                  −{formatPrice(order.discount_cents)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-zinc-600">
              <span>Shipping</span>
              <span className="tabular-nums">
                {order.shipping_cents === 0
                  ? 'Complimentary'
                  : formatPrice(order.shipping_cents)}
              </span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>Tax</span>
              <span className="tabular-nums">{formatPrice(order.tax_cents)}</span>
            </div>
            <div className="pt-3 border-t border-zinc-200 flex justify-between text-base font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatPrice(order.total_cents)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-2">
            {user && (
              <button
                type="button"
                onClick={() => navigate('/account')}
                className="px-6 py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800"
              >
                View Order History
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="px-6 py-3 border border-[#111111] text-[#111111] text-sm font-medium hover:bg-zinc-50"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (cart.items.length === 0) {
    return (
      <main className="max-w-[1320px] mx-auto px-6 py-20 text-center">
        <h1 className="font-display text-4xl text-[#111111]">
          Your bag is empty
        </h1>
        <p className="mt-2 text-sm text-zinc-500">
          Add pieces to your shopping bag before proceeding to checkout.
        </p>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="mt-6 px-6 py-3 bg-[#111111] text-white text-sm font-medium"
        >
          Browse Catalogue
        </button>
      </main>
    );
  }

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-20">
      <div className="pb-6 border-b border-zinc-200">
        <p className="text-xs tracking-widest uppercase text-zinc-500">
          Secure Order Placement
        </p>
        <h1 className="mt-1.5 font-display text-4xl font-medium text-[#111111]">
          Checkout
        </h1>
      </div>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <form
          id="checkout-form"
          onSubmit={(e) => void handleSubmitOrder(e)}
          className="lg:col-span-7 space-y-10"
        >
          {checkoutError && (
            <div
              role="alert"
              className="p-4 border border-[#111111] bg-zinc-50 text-sm text-[#111111] flex items-start gap-3"
            >
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{checkoutError}</span>
            </div>
          )}

          {/* 1. Contact */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#111111]">
              01. Client Information
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="chk-name" className="block text-xs text-zinc-600 mb-1">
                  Full Name
                </label>
                <input
                  id="chk-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="chk-email" className="block text-xs text-zinc-600 mb-1">
                  Email Address
                </label>
                <input
                  id="chk-email"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
            </div>
          </section>

          {/* 2. Delivery Address */}
          <section className="space-y-4 pt-6 border-t border-zinc-200">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#111111]">
                02. Delivery Address
              </h2>
              {savedAddresses.length > 0 && (
                <NovaSelect
                  aria-label="Choose saved address"
                  value={selectedAddressId}
                  placeholder="Load saved address..."
                  align="right"
                  onChange={(val) => {
                    setSelectedAddressId(val);
                    const addr = savedAddresses.find(
                      (a) => a.id === Number(val),
                    );
                    if (addr) {
                      setRecipientName(addr.recipient_name);
                      setLine1(addr.line1);
                      setLine2(addr.line2);
                      setCity(addr.city);
                      setStateRegion(addr.state);
                      setPostalCode(addr.postal_code);
                      setCountry(addr.country);
                      setPhone(addr.phone);
                    }
                  }}
                  options={[
                    { value: '', label: 'Load saved address...' },
                    ...savedAddresses.map((a) => ({
                      value: String(a.id),
                      label: `${a.label} — ${a.line1}`,
                    })),
                  ]}
                  className="text-xs min-w-[210px]"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="chk-recipient" className="block text-xs text-zinc-600 mb-1">
                  Recipient Name
                </label>
                <input
                  id="chk-recipient"
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="chk-line1" className="block text-xs text-zinc-600 mb-1">
                  Street Address
                </label>
                <input
                  id="chk-line1"
                  type="text"
                  required
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  placeholder="412 Mercer Street"
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="chk-line2" className="block text-xs text-zinc-600 mb-1">
                  Apartment / Suite (Optional)
                </label>
                <input
                  id="chk-line2"
                  type="text"
                  value={line2}
                  onChange={(e) => setLine2(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="chk-city" className="block text-xs text-zinc-600 mb-1">
                  City
                </label>
                <input
                  id="chk-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="chk-state" className="block text-xs text-zinc-600 mb-1">
                  State / Province
                </label>
                <input
                  id="chk-state"
                  type="text"
                  value={stateRegion}
                  onChange={(e) => setStateRegion(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="chk-postal" className="block text-xs text-zinc-600 mb-1">
                  Postal Code
                </label>
                <input
                  id="chk-postal"
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="chk-country" className="block text-xs text-zinc-600 mb-1">
                  Country
                </label>
                <input
                  id="chk-country"
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
                />
              </div>
            </div>
          </section>

          {/* 3. Shipping Method */}
          <section className="space-y-4 pt-6 border-t border-zinc-200">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#111111]">
              03. Shipping Method
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label
                className={`border p-4 cursor-pointer flex items-start gap-3 ${
                  shippingMethod === 'standard'
                    ? 'border-[#111111] bg-[#F7F7F7]'
                    : 'border-zinc-200'
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === 'standard'}
                  onChange={() => handleShippingChange('standard')}
                  className="mt-1"
                />
                <div className="text-xs">
                  <span className="font-semibold text-[#111111] block">
                    Standard Courier (3–5 days)
                  </span>
                  <span className="text-zinc-500 mt-0.5 block">
                    Complimentary over $350.00, otherwise $18.00
                  </span>
                </div>
              </label>

              <label
                className={`border p-4 cursor-pointer flex items-start gap-3 ${
                  shippingMethod === 'express'
                    ? 'border-[#111111] bg-[#F7F7F7]'
                    : 'border-zinc-200'
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === 'express'}
                  onChange={() => handleShippingChange('express')}
                  className="mt-1"
                />
                <div className="text-xs">
                  <span className="font-semibold text-[#111111] block">
                    Express Air Courier (1–2 days)
                  </span>
                  <span className="text-zinc-500 mt-0.5 block">$35.00 flat rate</span>
                </div>
              </label>
            </div>
          </section>

          {/* 4. TEST-MODE Payment Simulator */}
          <section className="space-y-4 pt-6 border-t border-zinc-200">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#111111]">
                04. Payment Simulation
              </h2>
              <span className="text-xs font-mono text-zinc-600">
                TEST-MODE GATEWAY
              </span>
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
              This environment operates in TEST-MODE. Do not enter real card
              numbers. Select a simulated gateway outcome to verify order
              placement, stock deduction, and error handling.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  id: 'approved' as const,
                  title: 'Approved Payment',
                  desc: 'Authorizes & places order immediately',
                },
                {
                  id: 'pending' as const,
                  title: 'Pending Verification',
                  desc: 'Places order awaiting confirmation',
                },
                {
                  id: 'declined' as const,
                  title: 'Declined Payment',
                  desc: 'Simulates failure & preserves bag',
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`border p-3.5 cursor-pointer text-xs ${
                    simulatedOutcome === opt.id
                      ? 'border-[#111111] bg-[#F7F7F7]'
                      : 'border-zinc-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="simulatedOutcome"
                      checked={simulatedOutcome === opt.id}
                      onChange={() => setSimulatedOutcome(opt.id)}
                    />
                    <span className="font-semibold text-[#111111]">
                      {opt.title}
                    </span>
                  </div>
                  <p className="mt-1.5 text-zinc-500 pl-5">{opt.desc}</p>
                </label>
              ))}
            </div>
          </section>
        </form>

        {/* Right Column: Order Summary & Coupon */}
        <aside className="lg:col-span-5 border border-zinc-200 bg-[#F7F7F7] p-6 sm:p-8 space-y-6 lg:sticky lg:top-24">
          <h2 className="font-display text-2xl text-[#111111]">Order Summary</h2>

          <ul className="divide-y divide-zinc-200 border-b border-zinc-200">
            {previewCart.items.map((item) => (
              <li
                key={item.itemId}
                className="py-3.5 flex items-center justify-between gap-4 text-xs"
              >
                <div>
                  <p className="font-medium text-[#111111]">
                    {item.productName} × {item.quantity}
                  </p>
                  <p className="text-zinc-500">
                    {item.colorName} · Size {item.size}
                  </p>
                </div>
                <span className="font-medium tabular-nums">
                  {formatPrice(item.lineTotalCents)}
                </span>
              </li>
            ))}
          </ul>

          {/* Coupon Entry */}
          <form onSubmit={(e) => void handleApplyCoupon(e)} className="space-y-2">
            <label htmlFor="coupon-input" className="block text-xs font-medium text-zinc-600">
              Promotion Code (try NOVA15 or WELCOME10)
            </label>
            <div className="flex gap-2">
              <input
                id="coupon-input"
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Enter code"
                className="flex-1 px-3 py-2 border border-zinc-300 bg-white text-xs uppercase font-mono"
              />
              <button
                type="submit"
                className="px-4 py-2 border border-[#111111] text-xs font-medium text-[#111111] hover:bg-white"
              >
                Apply
              </button>
            </div>
            {couponError && (
              <p className="text-xs text-red-700">{couponError}</p>
            )}
            {previewCart.coupon && (
              <p className="text-xs text-[#111111]">
                Applied: <strong>{previewCart.coupon.code}</strong>
              </p>
            )}
          </form>

          <div className="space-y-2.5 text-sm border-t border-zinc-200 pt-4">
            <div className="flex justify-between text-zinc-600">
              <span>Subtotal</span>
              <span className="tabular-nums">
                {formatPrice(previewCart.totals.subtotalCents)}
              </span>
            </div>
            {previewCart.totals.discountCents > 0 && (
              <div className="flex justify-between text-[#111111]">
                <span>Discount</span>
                <span className="tabular-nums">
                  −{formatPrice(previewCart.totals.discountCents)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-zinc-600">
              <span>Shipping ({shippingMethod})</span>
              <span className="tabular-nums">
                {previewCart.totals.shippingCents === 0
                  ? 'Complimentary'
                  : formatPrice(previewCart.totals.shippingCents)}
              </span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>Estimated Tax (8%)</span>
              <span className="tabular-nums">
                {formatPrice(previewCart.totals.taxCents)}
              </span>
            </div>
            <div className="pt-3 border-t border-zinc-200 flex justify-between text-base font-semibold text-[#111111]">
              <span>Total</span>
              <span className="tabular-nums">
                {formatPrice(previewCart.totals.totalCents)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            form="checkout-form"
            disabled={submitting}
            className="w-full py-3.5 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Processing Test Transaction...'
              : 'Place Test-Mode Order'}
          </button>
        </aside>
      </div>
    </main>
  );
}
