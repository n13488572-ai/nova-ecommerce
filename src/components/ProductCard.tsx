import { Heart } from 'lucide-react';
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
    <article className="group flex flex-col">
      <div className="relative aspect-[3/4] bg-[#F5F5F4] overflow-hidden border border-zinc-200/70">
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
              className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-zinc-100 to-zinc-200/60">
              <span className="font-display text-2xl tracking-widest text-zinc-700">
                NOVA
              </span>
              <span className="mt-2 text-xs text-zinc-500">{product.name}</span>
            </div>
          )}
        </a>

        <button
          type="button"
          onClick={() => void toggleWishlist(product.id)}
          aria-label={
            saved
              ? `Remove ${product.name} from wishlist`
              : `Save ${product.name} to wishlist`
          }
          className="absolute top-3 right-3 w-9 h-9 flex items-center justify-center bg-white/90 backdrop-blur-sm border border-zinc-200/80 text-[#111111] hover:bg-white transition-colors"
        >
          <Heart
            className="w-4 h-4"
            fill={saved ? '#111111' : 'none'}
            strokeWidth={1.6}
          />
        </button>
      </div>

      <div className="pt-3.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
          <div className="flex items-center gap-1.5 truncate">
            <span>{product.category_name}</span>
            {product.is_new_arrival === 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#111111]">New Arrival</span>
              </>
            )}
            {onSale && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#111111]">Seasonal Reduction</span>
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
            <div className="flex items-center gap-1 shrink-0" aria-label="Available colors">
              {uniqueColors.slice(0, 4).map((c) => (
                <span
                  key={c.name}
                  title={c.name}
                  className="w-2.5 h-2.5 rounded-full border border-zinc-300"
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
          className="text-[15px] font-medium text-[#111111] hover:underline underline-offset-4 leading-snug"
        >
          {product.name}
        </a>

        <div className="flex items-baseline gap-2.5 text-sm tabular-nums">
          <span className="font-medium text-[#111111]">
            {formatPrice(activePrice)}
          </span>
          {onSale && (
            <span className="text-zinc-400 line-through text-xs">
              {formatPrice(product.base_price_cents)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
