import { ArrowUpRight, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { Button, EmptyState } from '../components/ui';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../types';

export function WishlistPage() {
  const { wishlist, toggleWishlist, navigate } = useStore();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-10 pb-24">
      <div className="pb-8 border-b border-[#E5E0D8] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            Client Archive
          </p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl font-medium text-[#141311]">
            Saved Wishlist ({wishlist.length})
          </h1>
        </div>
        {wishlist.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/shop')}
          >
            Continue Browsing
          </Button>
        )}
      </div>

      <div className="mt-10">
        {wishlist.length === 0 ? (
          <EmptyState
            title="Your wishlist is empty"
            description="Explore our architectural tailoring and Italian leather collection to bookmark your preferred pieces."
            actionLabel="Explore Catalogue"
            onAction={() => navigate('/shop')}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-11">
            {wishlist.map((item) => {
              const activePrice = item.sale_price_cents ?? item.base_price_cents;
              const onSale =
                item.sale_price_cents !== null &&
                item.sale_price_cents < item.base_price_cents;
              return (
                <article
                  key={item.wishlist_item_id}
                  className="group flex flex-col rounded-3xl border border-[#E5E0D8] bg-white p-4 transition-all duration-300 hover:border-[#CFC8BC]"
                >
                  <div className="relative aspect-[3/4] rounded-2xl bg-[#EFECE6] overflow-hidden ring-1 ring-black/[0.05]">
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
                          className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center font-display text-xl tracking-widest text-[#6E6961]">
                          NOVA
                        </div>
                      )}
                    </a>

                    <button
                      type="button"
                      onClick={() => void toggleWishlist(item.product_id)}
                      aria-label={`Remove ${item.name} from wishlist`}
                      className="absolute top-3 right-3 w-9 h-9 rounded-full flex items-center justify-center bg-[#FAF9F7]/90 backdrop-blur-md ring-1 ring-black/[0.08] text-[#6E6961] hover:text-[#141311] hover:bg-white transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="pt-4 px-1 pb-1 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#6E6961]">
                        {item.category_name}
                      </p>
                      <a
                        href={`/product/${item.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/product/${item.slug}`);
                        }}
                        className="mt-1 block font-display text-lg font-medium text-[#141311] hover:opacity-75 transition-opacity leading-snug"
                      >
                        {item.name}
                      </a>
                      <div className="mt-1.5 flex items-baseline gap-2.5 tabular-nums">
                        <span className="text-sm font-semibold text-[#141311]">
                          {formatPrice(activePrice)}
                        </span>
                        {onSale && (
                          <span className="text-xs text-[#9A948B] line-through">
                            {formatPrice(item.base_price_cents)}
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      onClick={() => navigate(`/product/${item.slug}`)}
                    >
                      <span>View Piece</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
