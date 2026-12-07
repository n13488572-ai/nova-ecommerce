import { Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

export function WishlistPage() {
  const { user, wishlist, toggleWishlist, navigate } = useStore();

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-20">
      <div className="pb-6 border-b border-zinc-200 flex items-end justify-between">
        <div>
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            Saved Archive
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-medium text-[#111111]">
            Wishlist
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="text-sm text-[#111111] underline underline-offset-4"
        >
          Explore Catalogue
        </button>
      </div>

      {!user ? (
        <div className="my-14 py-16 border border-zinc-200 bg-[#F7F7F7] text-center px-6">
          <h2 className="font-display text-3xl text-[#111111]">
            Sign in to access your wishlist
          </h2>
          <p className="mt-2 text-sm text-zinc-500">
            Saved pieces synchronize across your sessions and devices.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="mt-6 px-6 py-3 bg-[#111111] text-white text-sm font-medium"
          >
            Sign In
          </button>
        </div>
      ) : wishlist.length === 0 ? (
        <div className="my-14 py-16 border border-zinc-200 bg-[#F7F7F7] text-center px-6">
          <h2 className="font-display text-3xl text-[#111111]">
            No pieces saved yet
          </h2>
          <p className="mt-2 text-sm text-zinc-500">
            Select the heart icon on any garment or accessory to bookmark it here.
          </p>
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="mt-6 px-6 py-3 bg-[#111111] text-white text-sm font-medium"
          >
            Browse Pieces
          </button>
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {wishlist.map((item) => {
            const activePrice = item.sale_price_cents ?? item.base_price_cents;
            return (
              <article key={item.wishlist_item_id} className="flex flex-col">
                <div className="relative aspect-[3/4] bg-[#F5F5F4] border border-zinc-200 overflow-hidden">
                  <a
                    href={`/product/${item.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/product/${item.slug}`);
                    }}
                    className="block w-full h-full"
                  >
                    {item.primary_image ? (
                      <img
                        src={item.primary_image}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-display text-2xl text-zinc-400">
                        NOVA
                      </div>
                    )}
                  </a>
                  <button
                    type="button"
                    onClick={() => void toggleWishlist(item.product_id)}
                    aria-label={`Remove ${item.name} from wishlist`}
                    className="absolute top-3 right-3 w-9 h-9 bg-white/90 border border-zinc-200 flex items-center justify-center text-zinc-600 hover:text-[#111111]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="pt-3.5 flex flex-col gap-1">
                  <span className="text-xs text-zinc-500">
                    {item.category_name} ·{' '}
                    {item.total_stock > 0 ? 'Available' : 'Sold Out'}
                  </span>
                  <a
                    href={`/product/${item.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/product/${item.slug}`);
                    }}
                    className="text-[15px] font-medium text-[#111111] hover:underline"
                  >
                    {item.name}
                  </a>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-medium tabular-nums">
                      {formatPrice(activePrice)}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/product/${item.slug}`)}
                      className="text-xs font-medium text-[#111111] underline underline-offset-4"
                    >
                      Select Size
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
