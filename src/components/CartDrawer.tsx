import { Minus, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

const FREE_SHIPPING_CENTS = 35000;

export function CartDrawer() {
  const { bagOpen, setBagOpen, cart, updateCartItem, removeCartItem, navigate } =
    useStore();

  if (!bagOpen) return null;

  const remainingForFree = Math.max(
    0,
    FREE_SHIPPING_CENTS - cart.totals.subtotalCents,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag"
    >
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity"
        onClick={() => setBagOpen(false)}
      />

      <aside className="relative z-10 w-full max-w-md bg-white h-full flex flex-col border-l border-zinc-200 shadow-xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-zinc-200">
          <h2 className="font-display text-2xl font-medium tracking-tight text-[#111111]">
            Shopping Bag ({cart.itemCount})
          </h2>
          <button
            type="button"
            onClick={() => setBagOpen(false)}
            aria-label="Close shopping bag"
            className="p-2 text-zinc-600 hover:text-[#111111] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {cart.items.length > 0 && (
          <div className="px-6 py-3 bg-[#F7F7F7] border-b border-zinc-200 text-xs text-zinc-600">
            {remainingForFree === 0 ? (
              <span>Complimentary standard shipping unlocked.</span>
            ) : (
              <span>
                Add{' '}
                <strong className="font-medium text-[#111111] tabular-nums">
                  {formatPrice(remainingForFree)}
                </strong>{' '}
                more for complimentary standard shipping.
              </span>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-6">
          {cart.items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <p className="font-display text-2xl text-[#111111]">
                Your bag is empty
              </p>
              <p className="mt-2 text-sm text-zinc-500 max-w-xs">
                Explore our Autumn / Winter tailoring, footwear, and leather goods.
              </p>
              <button
                type="button"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/shop');
                }}
                className="mt-6 px-6 py-2.5 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 transition-colors"
              >
                Explore Catalogue
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200">
              {cart.items.map((item) => (
                <li key={item.itemId} className="py-5 first:pt-0 flex gap-4">
                  <div className="w-20 h-26 bg-[#F5F5F4] border border-zinc-200/70 shrink-0 overflow-hidden">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] tracking-widest text-zinc-500">
                        NOVA
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <a
                          href={`/product/${item.productSlug}`}
                          onClick={(e) => {
                            e.preventDefault();
                            setBagOpen(false);
                            navigate(`/product/${item.productSlug}`);
                          }}
                          className="text-sm font-medium text-[#111111] hover:underline truncate"
                        >
                          {item.productName}
                        </a>
                        <button
                          type="button"
                          onClick={() => void removeCartItem(item.itemId)}
                          aria-label={`Remove ${item.productName}`}
                          className="text-zinc-400 hover:text-[#111111] p-1 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        {item.colorName} · Size {item.size}
                      </p>
                      <p className="mt-0.5 text-[11px] font-mono text-zinc-400">
                        {item.sku}
                      </p>
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center border border-zinc-200">
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartItem(item.itemId, item.quantity - 1)
                          }
                          aria-label={`Decrease quantity for ${item.productName}`}
                          className="w-8 h-8 flex items-center justify-center text-zinc-600 hover:text-[#111111] hover:bg-zinc-50"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs tabular-nums font-medium">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartItem(item.itemId, item.quantity + 1)
                          }
                          disabled={item.quantity >= item.stockQuantity}
                          aria-label={`Increase quantity for ${item.productName}`}
                          className="w-8 h-8 flex items-center justify-center text-zinc-600 hover:text-[#111111] hover:bg-zinc-50 disabled:opacity-30"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <span className="text-sm font-medium tabular-nums text-[#111111]">
                        {formatPrice(item.lineTotalCents)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {cart.items.length > 0 && (
          <div className="border-t border-zinc-200 px-6 py-5 bg-white space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600">Subtotal</span>
              <span className="font-medium tabular-nums text-[#111111]">
                {formatPrice(cart.totals.subtotalCents)}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Taxes, promotions, and shipping options calculated at checkout.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/cart');
                }}
                className="px-4 py-3 border border-[#111111] text-[#111111] text-sm font-medium hover:bg-zinc-50 transition-colors"
              >
                View Bag
              </button>
              <button
                type="button"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/checkout');
                }}
                className="px-4 py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 transition-colors"
              >
                Checkout
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
