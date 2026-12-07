import { Minus, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

export function CartPage() {
  const { cart, updateCartItem, removeCartItem, navigate } = useStore();

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-20">
      <div className="pb-6 border-b border-zinc-200 flex items-end justify-between">
        <div>
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            Order Review
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-medium text-[#111111]">
            Shopping Bag ({cart.itemCount})
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="text-sm text-[#111111] underline underline-offset-4"
        >
          Continue Shopping
        </button>
      </div>

      {cart.items.length === 0 ? (
        <div className="my-14 py-16 border border-zinc-200 bg-[#F7F7F7] text-center px-6">
          <h2 className="font-display text-3xl text-[#111111]">
            Your shopping bag is currently empty
          </h2>
          <p className="mt-2 text-sm text-zinc-500">
            Select a piece from our collection to begin your order.
          </p>
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="mt-6 px-6 py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800"
          >
            Browse Catalogue
          </button>
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-8 divide-y divide-zinc-200 border-t border-b border-zinc-200">
            {cart.items.map((item) => (
              <div
                key={item.itemId}
                className="py-6 flex flex-col sm:flex-row gap-6 items-start sm:items-center"
              >
                <div className="w-24 h-32 bg-[#F5F5F4] border border-zinc-200 shrink-0 overflow-hidden">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400">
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
                    className="text-base font-medium text-[#111111] hover:underline"
                  >
                    {item.productName}
                  </a>
                  <p className="mt-1 text-xs text-zinc-500">
                    {item.colorName} · Size {item.size} ·{' '}
                    <span className="font-mono">{item.sku}</span>
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                    Unit price: {formatPrice(item.unitPriceCents)} ·{' '}
                    {item.stockQuantity} available
                  </p>
                </div>

                <div className="flex items-center gap-6 w-full sm:w-auto justify-between">
                  <div className="inline-flex items-center border border-zinc-300">
                    <button
                      type="button"
                      onClick={() =>
                        void updateCartItem(item.itemId, item.quantity - 1)
                      }
                      aria-label={`Decrease quantity for ${item.productName}`}
                      className="w-9 h-9 flex items-center justify-center hover:bg-zinc-50"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-10 text-center text-xs font-medium tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={item.quantity >= item.stockQuantity}
                      onClick={() =>
                        void updateCartItem(item.itemId, item.quantity + 1)
                      }
                      aria-label={`Increase quantity for ${item.productName}`}
                      className="w-9 h-9 flex items-center justify-center hover:bg-zinc-50 disabled:opacity-30"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <span className="text-sm font-medium tabular-nums min-w-[80px] text-right">
                    {formatPrice(item.lineTotalCents)}
                  </span>

                  <button
                    type="button"
                    onClick={() => void removeCartItem(item.itemId)}
                    aria-label={`Remove ${item.productName} from bag`}
                    className="p-2 text-zinc-400 hover:text-[#111111]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <aside className="lg:col-span-4 border border-zinc-200 bg-[#F7F7F7] p-6 space-y-5">
            <h2 className="font-display text-2xl text-[#111111]">Summary</h2>
            <div className="space-y-3 text-sm border-b border-zinc-200 pb-4">
              <div className="flex justify-between">
                <span className="text-zinc-600">Subtotal</span>
                <span className="font-medium tabular-nums">
                  {formatPrice(cart.totals.subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600">Estimated Shipping</span>
                <span className="tabular-nums">
                  {cart.totals.freeShippingApplied
                    ? 'Complimentary'
                    : formatPrice(cart.totals.shippingCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600">Estimated Tax (8%)</span>
                <span className="tabular-nums">
                  {formatPrice(cart.totals.taxCents)}
                </span>
              </div>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <span>Estimated Total</span>
              <span className="tabular-nums">
                {formatPrice(cart.totals.totalCents)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="w-full py-3.5 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 transition-colors"
            >
              Proceed to Checkout
            </button>
          </aside>
        </div>
      )}
    </main>
  );
}
