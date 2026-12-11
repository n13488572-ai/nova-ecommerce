import { Minus, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from './ui';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

const FREE_SHIPPING_CENTS = 35000;

export function CartDrawer() {
  const { bagOpen, setBagOpen, cart, updateCartItem, removeCartItem, navigate } =
    useStore();
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (!bagOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBagOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bagOpen, setBagOpen]);

  if (!bagOpen) return null;

  const remainingForFree = Math.max(
    0,
    FREE_SHIPPING_CENTS - cart.totals.subtotalCents,
  );
  const freeShippingProgress = Math.min(
    100,
    Math.round((cart.totals.subtotalCents / FREE_SHIPPING_CENTS) * 100),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag"
    >
      <div
        className="fixed inset-0 bg-black/35 backdrop-blur-xs transition-opacity"
        onClick={() => setBagOpen(false)}
      />

      <aside className="relative z-10 w-full max-w-md bg-[#FAF9F7] h-full flex flex-col border-l border-[#E5E0D8] sm:rounded-l-3xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E5E0D8]">
          <h2 className="font-display text-2xl font-medium text-[#141311]">
            Shopping Bag ({cart.itemCount})
          </h2>
          <button
            type="button"
            onClick={() => setBagOpen(false)}
            aria-label="Close shopping bag"
            className="p-2 rounded-full text-[#6E6961] hover:text-[#141311] hover:bg-[#EFECE6] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {cart.items.length > 0 && (
          <div className="px-6 py-3.5 bg-[#F2EFEA] border-b border-[#E5E0D8] text-xs text-[#6E6961] space-y-2">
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
                more for complimentary standard shipping.
              </span>
            )}
            <div className="h-1 w-full rounded-full bg-[#DED8CE] overflow-hidden">
              <div
                className="h-full bg-[#141311] rounded-full transition-all duration-300"
                style={{ width: `${freeShippingProgress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-6">
          {cart.items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <p className="font-display text-2xl font-medium text-[#141311]">
                Your bag is empty
              </p>
              <p className="mt-2.5 text-sm text-[#6E6961] max-w-xs leading-relaxed">
                Explore our Autumn / Winter tailoring, footwear, and leather goods.
              </p>
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/shop');
                }}
                className="mt-6"
              >
                Explore Catalogue
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-[#E5E0D8]">
              {cart.items.map((item) => (
                <li key={item.itemId} className="py-5 first:pt-0 flex gap-4">
                  <div className="w-20 h-26 rounded-xl bg-[#EFECE6] ring-1 ring-black/[0.06] shrink-0 overflow-hidden">
                    {item.imageUrl && !failedImages[item.itemId] ? (
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [item.itemId]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] tracking-widest text-[#6E6961]">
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
                          className="text-sm font-medium text-[#141311] hover:opacity-75 transition-opacity truncate"
                        >
                          {item.productName}
                        </a>
                        <button
                          type="button"
                          onClick={() => void removeCartItem(item.itemId)}
                          aria-label={`Remove ${item.productName}`}
                          className="text-[#8C857B] hover:text-[#141311] hover:bg-[#EFECE6] rounded-full p-1.5 shrink-0 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-[#6E6961]">
                        {item.colorName} · Size {item.size}
                      </p>
                      <p className="mt-0.5 text-[11px] font-mono text-[#8C857B]">
                        {item.sku}
                      </p>
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-full border border-[#DED8CE] bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartItem(item.itemId, item.quantity - 1)
                          }
                          aria-label={`Decrease quantity for ${item.productName}`}
                          className="w-8 h-8 flex items-center justify-center text-[#6E6961] hover:text-[#141311] hover:bg-[#F4F2EE] cursor-pointer transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs tabular-nums font-medium text-[#141311]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartItem(item.itemId, item.quantity + 1)
                          }
                          disabled={item.quantity >= item.stockQuantity}
                          aria-label={`Increase quantity for ${item.productName}`}
                          className="w-8 h-8 flex items-center justify-center text-[#6E6961] hover:text-[#141311] hover:bg-[#F4F2EE] disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <span className="text-sm font-medium tabular-nums text-[#141311]">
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
          <div className="border-t border-[#E5E0D8] px-6 py-5 bg-white space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#6E6961]">Subtotal</span>
              <span className="font-semibold tabular-nums text-[#141311]">
                {formatPrice(cart.totals.subtotalCents)}
              </span>
            </div>
            <p className="text-xs text-[#6E6961]">
              Taxes, promotions, and shipping options calculated at checkout.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/cart');
                }}
              >
                View Bag
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setBagOpen(false);
                  navigate('/checkout');
                }}
              >
                Checkout
              </Button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
