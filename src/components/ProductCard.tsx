import { ArrowUpRight, Heart } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { type Product, formatPrice } from '../types';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const { navigate, toggleWishlist, isInWishlist } = useStore();
  const [imgFailed, setImgFailed] = useState(false);

  const saved = isInWishlist(product.id);
  const onSale =
    product.sale_price_cents !== null &&
    product.sale_price_cents < product.base_price_cents;
  const activePrice = product.sale_price_cents ?? product.base_price_cents;

  const uniqueColors = Array.from(
    new Map(
      (product.variants || []).map((v) => [
        v.color_name,
        { name: v.color_name, hex: v.color_hex },
      ]),
    ).values(),
  );

  const totalStock =
    product.total_stock ??
    (product.variants || []).reduce((sum, v) => sum + v.stock_quantity, 0);

  return (
    <article className="group flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5">
      <div className="relative aspect-[3/4] rounded-2xl bg-[#EFECE6] overflow-hidden ring-1 ring-black/[0.06] group-hover:ring-black/[0.12] transition-all duration-300">
        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            navigate(`/product/${product.slug}`);
          }}
          className="block w-full h-full"
        >
          {product.primary_image && !imgFailed ? (
            <img
              src={product.primary_image}
              alt={product.name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#F4F2EE] to-[#E6E1D8]">
              <span className="font-display text-2xl tracking-[0.24em] text-[#6E6961]">
                NOVA
              </span>
              <span className="mt-2 text-xs text-[#6E6961]">{product.name}</span>
            </div>
          )}

          {/* Subtle frosted quick-explore reveal on hover */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 bottom-3 px-3.5 py-2.5 rounded-xl bg-[#FAF9F7]/90 backdrop-blur-md text-[#141311] text-xs font-medium flex items-center justify-between opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] shadow-sm"
          >
            <span>Explore Silhouette</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </a>

        <button
          type="button"
          onClick={() => void toggleWishlist(product.id)}
          aria-label={
            saved
              ? `Remove ${product.name} from wishlist`
              : `Save ${product.name} to wishlist`
          }
          className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full flex items-center justify-center bg-[#FAF9F7]/90 backdrop-blur-md ring-1 ring-black/[0.08] text-[#141311] hover:bg-white hover:scale-105 shadow-xs transition-all duration-200 cursor-pointer"
        >
          <Heart
            className="w-4 h-4"
            fill={saved ? '#141311' : 'none'}
            strokeWidth={1.6}
          />
        </button>
      </div>

      <div className="pt-4 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs text-[#6E6961]">
          <div className="flex items-center gap-1.5 truncate">
            <span>{product.category_name}</span>
            {product.is_new_arrival === 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#141311] font-medium">New Arrival</span>
              </>
            )}
            {onSale && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#8C6D46] font-medium">Seasonal Reduction</span>
              </>
            )}
            {totalStock === 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Sold Out</span>
              </>
            )}
          </div>
          {uniqueColors.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0" aria-label="Available colors">
              {uniqueColors.slice(0, 4).map((c) => (
                <span
                  key={c.name}
                  title={c.name}
                  className="w-2.5 h-2.5 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          )}
        </div>

        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            navigate(`/product/${product.slug}`);
          }}
          className="text-base font-medium text-[#141311] hover:opacity-75 transition-opacity leading-snug"
        >
          {product.name}
        </a>

        <div className="flex items-baseline gap-2.5 text-[15px] tabular-nums">
          <span className="font-medium text-[#141311]">
            {formatPrice(activePrice)}
          </span>
          {onSale && (
            <span className="text-[#9A948B] line-through text-xs">
              {formatPrice(product.base_price_cents)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
