import { CheckCircle2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { Alert, Button, EmptyState, TextField } from '../components/ui';
import { useStore } from '../context/StoreContext';
import {
  type Address,
  type CartPayload,
  type Order,
  type OrderItem,
  type OrderPayment,
  formatPrice,
} from '../types';
import {
  validateEmail,
  validateFullName,
  validateShippingAddress,
} from '../utils/validation';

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
  const submittingRef = useRef(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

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
            setSelectedAddressId(String(def.id));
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
      } else if (!code.trim()) {
        setAppliedCouponCode('');
      }
    } catch {
      // Ignore transient preview failure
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

  const handleRemoveCoupon = async () => {
    setCouponInput('');
    setAppliedCouponCode('');
    await recalculatePreview('', shippingMethod);
    notify('Promotion code removed.', 'info');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setCheckoutError('');

    const nextErrors: Record<string, string> = {};
    const nameErr = validateFullName(customerName);
    if (nameErr) nextErrors.customerName = nameErr;
    const emailErr = validateEmail(customerEmail);
    if (emailErr) nextErrors.customerEmail = emailErr;

    const addrErrors = validateShippingAddress({
      recipientName,
      line1,
      line2,
      city,
      state: stateRegion,
      postalCode,
      country,
      phone,
    });
    for (const [k, v] of Object.entries(addrErrors)) {
      if (v) nextErrors[k] = v;
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setCheckoutError('Please complete all required contact and shipping fields.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const res = await apiRequest<{
        order: Order;
        items: OrderItem[];
        payment: OrderPayment;
      }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          shippingAddress: {
            recipientName: recipientName.trim(),
            line1: line1.trim(),
            line2: line2.trim(),
            city: city.trim(),
            state: stateRegion.trim(),
            postalCode: postalCode.trim(),
            country: country.trim(),
            phone: phone.trim(),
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
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (confirmedOrder) {
    const { order, items, payment } = confirmedOrder;
    return (
      <main className="max-w-3xl mx-auto px-5 sm:px-8 py-16">
        <div className="rounded-3xl border border-[#E5E0D8] bg-white p-8 sm:p-10 space-y-8 shadow-xs">
          <div className="flex items-start gap-4 pb-6 border-b border-[#E5E0D8]">
            <CheckCircle2 className="w-7 h-7 text-[#141311] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-[#6E6961]">
                Order {order.order_number} ·{' '}
                {order.payment_status === 'paid'
                  ? 'Paid (Test Mode)'
                  : 'Pending Verification (Test Mode)'}
              </p>
              <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#141311]">
                Thank you, {order.customer_name}
              </h1>
              <p className="mt-2 text-sm text-[#5C574F]">
                {payment.status_message}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div>
              <span className="text-[#6E6961] block">Transaction Reference</span>
              <span className="mt-1 font-mono text-[#141311] block">
                {payment.transaction_ref}
              </span>
            </div>
            <div>
              <span className="text-[#6E6961] block">Order Status</span>
              <span className="mt-1 font-medium uppercase text-[#141311] block">
                {order.status} · {order.shipping_method} shipping
              </span>
            </div>
          </div>

          <div className="border-t border-b border-[#E5E0D8] divide-y divide-[#E5E0D8]">
            {items.map((item) => (
              <div
                key={item.id}
                className="py-4 flex items-center justify-between gap-4 text-sm"
              >
                <div>
                  <p className="font-medium text-[#141311]">
                    {item.product_name_snapshot}
                  </p>
                  <p className="text-xs text-[#6E6961]">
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
            <div className="flex justify-between text-[#5C574F]">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatPrice(order.subtotal_cents)}</span>
            </div>
            {order.discount_cents > 0 && (
              <div className="flex justify-between text-[#141311]">
                <span>Promotion ({order.coupon_code})</span>
                <span className="tabular-nums">
                  −{formatPrice(order.discount_cents)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#5C574F]">
              <span>Shipping</span>
              <span className="tabular-nums">
                {order.shipping_cents === 0
                  ? 'Complimentary'
                  : formatPrice(order.shipping_cents)}
              </span>
            </div>
            <div className="flex justify-between text-[#5C574F]">
              <span>Tax</span>
              <span className="tabular-nums">{formatPrice(order.tax_cents)}</span>
            </div>
            <div className="pt-3 border-t border-[#E5E0D8] flex justify-between text-base font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatPrice(order.total_cents)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            {user && (
              <Button variant="primary" size="md" onClick={() => navigate('/account')}>
                View Order History
              </Button>
            )}
            <Button variant="secondary" size="md" onClick={() => navigate('/shop')}>
              Continue Shopping
            </Button>
          </div>
        </div>
      </main>
    );
  }

  if (cart.items.length === 0) {
    return (
      <main className="max-w-[1320px] mx-auto px-5 sm:px-8 py-20">
        <EmptyState
          title="Your bag is empty"
          description="Add pieces to your shopping bag before proceeding to checkout."
          actionLabel="Browse Catalogue"
          onAction={() => navigate('/shop')}
        />
      </main>
    );
  }

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-10 pb-20">
      <div className="pb-8 border-b border-[#E5E0D8]">
        <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
          Secure Order Placement
        </p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl font-medium text-[#141311]">
          Checkout
        </h1>
      </div>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <form
          id="checkout-form"
          noValidate
          onSubmit={(e) => void handleSubmitOrder(e)}
          className="lg:col-span-7 space-y-8"
        >
          {checkoutError && <Alert tone="error">{checkoutError}</Alert>}

          {/* 1. Contact */}
          <section className="rounded-3xl border border-[#E5E0D8] bg-white p-6 sm:p-8 space-y-5">
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#141311]">
              01. Client Information
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                id="chk-name"
                label="Full Name"
                required
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setFieldErrors((p) => ({ ...p, customerName: '' }));
                }}
                error={fieldErrors.customerName}
              />
              <TextField
                id="chk-email"
                label="Email Address"
                type="email"
                required
                value={customerEmail}
                onChange={(e) => {
                  setCustomerEmail(e.target.value);
                  setFieldErrors((p) => ({ ...p, customerEmail: '' }));
                }}
                error={fieldErrors.customerEmail}
              />
            </div>
          </section>

          {/* 2. Delivery Address */}
          <section className="rounded-3xl border border-[#E5E0D8] bg-white p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#141311]">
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
                      setFieldErrors({});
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
                <TextField
                  id="chk-recipient"
                  label="Recipient Name"
                  required
                  value={recipientName}
                  onChange={(e) => {
                    setRecipientName(e.target.value);
                    setFieldErrors((p) => ({ ...p, recipientName: '' }));
                  }}
                  error={fieldErrors.recipientName}
                />
              </div>
              <div className="sm:col-span-2">
                <TextField
                  id="chk-line1"
                  label="Street Address"
                  required
                  value={line1}
                  onChange={(e) => {
                    setLine1(e.target.value);
                    setFieldErrors((p) => ({ ...p, line1: '' }));
                  }}
                  placeholder="412 Mercer Street"
                  error={fieldErrors.line1}
                />
              </div>
              <div className="sm:col-span-2">
                <TextField
                  id="chk-line2"
                  label="Apartment / Suite (Optional)"
                  value={line2}
                  onChange={(e) => setLine2(e.target.value)}
                />
              </div>
              <TextField
                id="chk-city"
                label="City"
                required
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setFieldErrors((p) => ({ ...p, city: '' }));
                }}
                error={fieldErrors.city}
              />
              <TextField
                id="chk-state"
                label="State / Province"
                value={stateRegion}
                onChange={(e) => setStateRegion(e.target.value)}
              />
              <TextField
                id="chk-postal"
                label="Postal Code"
                required
                value={postalCode}
                onChange={(e) => {
                  setPostalCode(e.target.value);
                  setFieldErrors((p) => ({ ...p, postalCode: '' }));
                }}
                error={fieldErrors.postalCode}
              />
              <TextField
                id="chk-country"
                label="Country"
                required
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value);
                  setFieldErrors((p) => ({ ...p, country: '' }));
                }}
                error={fieldErrors.country}
              />
            </div>
          </section>

          {/* 3. Shipping Method */}
          <section className="rounded-3xl border border-[#E5E0D8] bg-white p-6 sm:p-8 space-y-5">
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#141311]">
              03. Shipping Method
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label
                className={`rounded-2xl border p-4 cursor-pointer flex items-start gap-3 transition-colors ${
                  shippingMethod === 'standard'
                    ? 'border-[#141311] bg-[#F2EFEA]'
                    : 'border-[#E5E0D8] hover:border-[#CFC8BC]'
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === 'standard'}
                  onChange={() => handleShippingChange('standard')}
                  className="mt-1 accent-[#141311]"
                />
                <div className="text-xs">
                  <span className="font-semibold text-[#141311] block">
                    Standard Courier (3–5 days)
                  </span>
                  <span className="text-[#6E6961] mt-0.5 block">
                    Complimentary over $350.00, otherwise $18.00
                  </span>
                </div>
              </label>

              <label
                className={`rounded-2xl border p-4 cursor-pointer flex items-start gap-3 transition-colors ${
                  shippingMethod === 'express'
                    ? 'border-[#141311] bg-[#F2EFEA]'
                    : 'border-[#E5E0D8] hover:border-[#CFC8BC]'
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === 'express'}
                  onChange={() => handleShippingChange('express')}
                  className="mt-1 accent-[#141311]"
                />
                <div className="text-xs">
                  <span className="font-semibold text-[#141311] block">
                    Express Air Courier (1–2 days)
                  </span>
                  <span className="text-[#6E6961] mt-0.5 block">$35.00 flat rate</span>
                </div>
              </label>
            </div>
          </section>

          {/* 4. TEST-MODE Payment Simulator */}
          <section className="rounded-3xl border border-[#E5E0D8] bg-white p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#141311]">
                04. Payment Simulation
              </h2>
              <span className="text-xs font-mono text-[#6E6961]">
                TEST-MODE GATEWAY
              </span>
            </div>
            <p className="text-xs text-[#6E6961] leading-relaxed">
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
                  className={`rounded-2xl border p-4 cursor-pointer text-xs transition-colors ${
                    simulatedOutcome === opt.id
                      ? 'border-[#141311] bg-[#F2EFEA]'
                      : 'border-[#E5E0D8] hover:border-[#CFC8BC]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="simulatedOutcome"
                      checked={simulatedOutcome === opt.id}
                      onChange={() => setSimulatedOutcome(opt.id)}
                      className="accent-[#141311]"
                    />
                    <span className="font-semibold text-[#141311]">
                      {opt.title}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[#6E6961] pl-5">{opt.desc}</p>
                </label>
              ))}
            </div>
          </section>
        </form>

        {/* Right Column: Order Summary & Coupon */}
        <aside className="lg:col-span-5 rounded-3xl border border-[#E5E0D8] bg-[#F2EFEA] p-7 sm:p-8 space-y-6 lg:sticky lg:top-24">
          <h2 className="font-display text-2xl font-medium text-[#141311]">
            Order Summary
          </h2>

          <ul className="divide-y divide-[#DED8CE] border-b border-[#DED8CE]">
            {previewCart.items.map((item) => (
              <li
                key={item.itemId}
                className="py-3.5 flex items-center justify-between gap-4 text-xs"
              >
                <div>
                  <p className="font-medium text-[#141311]">
                    {item.productName} × {item.quantity}
                  </p>
                  <p className="text-[#6E6961]">
                    {item.colorName} · Size {item.size}
                  </p>
                </div>
                <span className="font-medium tabular-nums text-[#141311]">
                  {formatPrice(item.lineTotalCents)}
                </span>
              </li>
            ))}
          </ul>

          {/* Coupon Entry */}
          <form onSubmit={(e) => void handleApplyCoupon(e)} className="space-y-2">
            <label htmlFor="coupon-input" className="block text-xs font-medium text-[#5C574F]">
              Promotion Code (try NOVA15 or WELCOME10)
            </label>
            <div className="flex gap-2">
              <input
                id="coupon-input"
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Enter code"
                className="flex-1 px-4 py-2 rounded-full border border-[#DED8CE] bg-white text-xs uppercase font-mono focus:border-[#141311] focus:outline-none transition-colors"
              />
              <Button type="submit" variant="secondary" size="sm">
                Apply
              </Button>
            </div>
            {couponError && <p className="text-xs text-rose-700">{couponError}</p>}
            {previewCart.coupon && (
              <div className="flex items-center justify-between text-xs text-[#141311] pt-1">
                <span>
                  Applied: <strong>{previewCart.coupon.code}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void handleRemoveCoupon()}
                  className="text-[#6E6961] hover:text-[#141311] underline underline-offset-4 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </form>

          <div className="space-y-2.5 text-sm border-t border-[#DED8CE] pt-4">
            <div className="flex justify-between text-[#5C574F]">
              <span>Subtotal</span>
              <span className="tabular-nums text-[#141311]">
                {formatPrice(previewCart.totals.subtotalCents)}
              </span>
            </div>
            {previewCart.totals.discountCents > 0 && (
              <div className="flex justify-between text-[#141311]">
                <span>Discount</span>
                <span className="tabular-nums">
                  −{formatPrice(previewCart.totals.discountCents)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#5C574F]">
              <span>Shipping ({shippingMethod})</span>
              <span className="tabular-nums text-[#141311]">
                {previewCart.totals.shippingCents === 0
                  ? 'Complimentary'
                  : formatPrice(previewCart.totals.shippingCents)}
              </span>
            </div>
            <div className="flex justify-between text-[#5C574F]">
              <span>Estimated Tax (8%)</span>
              <span className="tabular-nums text-[#141311]">
                {formatPrice(previewCart.totals.taxCents)}
              </span>
            </div>
            <div className="pt-3 border-t border-[#DED8CE] flex justify-between text-base font-semibold text-[#141311]">
              <span>Total</span>
              <span className="tabular-nums">
                {formatPrice(previewCart.totals.totalCents)}
              </span>
            </div>
          </div>

          <Button
            type="submit"
            form="checkout-form"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
          >
            {submitting
              ? 'Processing Test Transaction...'
              : 'Place Test-Mode Order'}
          </Button>
        </aside>
      </div>
    </main>
  );
}
