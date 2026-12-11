import { Minus, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, EmptyState } from '../components/ui';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

const FREE_SHIPPING_CENTS = 35000;

export function CartPage() {
  const { cart, updateCartItem, removeCartItem, navigate } = useStore();
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  const remainingForFree = Math.max(
    0,
    FREE_SHIPPING_CENTS - cart.totals.subtotalCents,
  );
  const freeShippingProgress = Math.min(
    100,
    Math.round((cart.totals.subtotalCents / FREE_SHIPPING_CENTS) * 100),
  );

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-10 pb-20">
      <div className="pb-8 border-b border-[#E5E0D8] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            Order Review
          </p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl font-medium text-[#141311]">
            Shopping Bag ({cart.itemCount})
          </h1>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate('/shop')}>
          Continue Shopping
        </Button>
      </div>

      {cart.items.length === 0 ? (
        <div className="my-14">
          <EmptyState
            title="Your shopping bag is currently empty"
            description="Select a piece from our seasonal tailoring, footwear, or leather collection to begin your order."
            actionLabel="Browse Catalogue"
            onAction={() => navigate('/shop')}
          />
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-8 space-y-4">
            {cart.items.map((item) => (
              <div
                key={item.itemId}
                className="rounded-2xl border border-[#E5E0D8] bg-white p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center"
              >
                <div className="w-24 h-32 rounded-xl bg-[#EFECE6] ring-1 ring-black/[0.05] shrink-0 overflow-hidden">
                  {item.imageUrl && !failedImages[item.itemId] ? (
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [item.itemId]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-display text-xs tracking-widest text-[#8C857B]">
                      NOVA
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <a
                    href={`/product/${item.productSlug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/product/${item.productSlug}`);
                    }}
                    className="text-base font-medium text-[#141311] hover:opacity-75 transition-opacity"
                  >
                    {item.productName}
                  </a>
                  <p className="mt-1 text-xs text-[#6E6961]">
                    {item.colorName} · Size {item.size} ·{' '}
                    <span className="font-mono">{item.sku}</span>
                  </p>
                  <p className="mt-1 text-xs text-[#6E6961] tabular-nums">
                    Unit price: {formatPrice(item.unitPriceCents)} ·{' '}
                    {item.stockQuantity} available
                  </p>
                </div>

                <div className="flex items-center gap-5 w-full sm:w-auto justify-between">
                  <div className="inline-flex items-center rounded-full border border-[#DED8CE] bg-[#FAF9F7] overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        void updateCartItem(item.itemId, item.quantity - 1)
                      }
                      aria-label={`Decrease quantity for ${item.productName}`}
                      className="w-9 h-9 flex items-center justify-center text-[#6E6961] hover:text-[#141311] hover:bg-[#EFECE6] cursor-pointer transition-colors"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-9 text-center text-xs font-medium tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={item.quantity >= item.stockQuantity}
                      onClick={() =>
                        void updateCartItem(item.itemId, item.quantity + 1)
                      }
                      aria-label={`Increase quantity for ${item.productName}`}
                      className="w-9 h-9 flex items-center justify-center text-[#6E6961] hover:text-[#141311] hover:bg-[#EFECE6] disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <span className="text-sm font-semibold tabular-nums min-w-[80px] text-right">
                    {formatPrice(item.lineTotalCents)}
                  </span>

                  <button
                    type="button"
                    onClick={() => void removeCartItem(item.itemId)}
                    aria-label={`Remove ${item.productName} from bag`}
                    className="p-2 rounded-full text-[#8C857B] hover:text-[#141311] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <aside className="lg:col-span-4 rounded-3xl border border-[#E5E0D8] bg-[#F2EFEA] p-7 space-y-5 lg:sticky lg:top-24">
            <h2 className="font-display text-2xl font-medium text-[#141311]">
              Summary
            </h2>

            <div className="space-y-2 text-xs text-[#5C574F]">
              {remainingForFree === 0 ? (
                <span className="font-medium text-[#141311] block">
                  Complimentary standard shipping unlocked.
                </span>
              ) : (
                <span className="block">
                  Add{' '}
                  <strong className="font-medium text-[#141311] tabular-nums">
                    {formatPrice(remainingForFree)}
                  </strong>{' '}
                  more for complimentary shipping.
                </span>
              )}
              <div className="h-1 w-full rounded-full bg-[#DED8CE] overflow-hidden">
                <div
                  className="h-full bg-[#141311] rounded-full transition-all duration-300"
                  style={{ width: `${freeShippingProgress}%` }}
                />
              </div>
            </div>

            <div className="space-y-3 text-sm border-t border-b border-[#DED8CE] py-4">
              <div className="flex justify-between">
                <span className="text-[#5C574F]">Subtotal</span>
                <span className="font-medium tabular-nums text-[#141311]">
                  {formatPrice(cart.totals.subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C574F]">Estimated Shipping</span>
                <span className="tabular-nums text-[#141311]">
                  {cart.totals.freeShippingApplied
                    ? 'Complimentary'
                    : formatPrice(cart.totals.shippingCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C574F]">Estimated Tax (8%)</span>
                <span className="tabular-nums text-[#141311]">
                  {formatPrice(cart.totals.taxCents)}
                </span>
              </div>
            </div>

            <div className="flex justify-between text-base font-semibold text-[#141311]">
              <span>Estimated Total</span>
              <span className="tabular-nums">
                {formatPrice(cart.totals.totalCents)}
              </span>
            </div>

            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => navigate('/checkout')}
            >
              Proceed to Checkout
            </Button>
          </aside>
        </div>
      )}
    </main>
  );
}
