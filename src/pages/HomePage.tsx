import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import type { Product } from '../types';

const HERO_IMAGE = '/src/assets/images/nova_hero_editorial_1796642039088.jpg';

export function HomePage() {
  const { navigate, collections } = useStore();
  const [featuredProducts, setFeaturedProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<{ products: Product[] }>('/api/products?featured=1&pageSize=6')
      .then((res) => {
        if (active) setFeaturedProducts(res.products);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryCollection = collections[0];
  const secondaryCollection = collections[1];

  return (
    <main>
      {/* 1. Editorial Fashion Hero */}
      <section className="relative w-full h-[76vh] min-h-[520px] max-h-[820px] bg-zinc-100 overflow-hidden">
        <img
          src={HERO_IMAGE}
          alt="NOVA Autumn Winter 2026 Tailored Overcoat Campaign"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/10"
          aria-hidden="true"
        />
        <div className="absolute inset-0 max-w-[1320px] mx-auto px-6 pb-14 flex flex-col justify-end items-start text-white">
          <p className="text-xs tracking-[0.2em] uppercase text-white/85">
            Autumn / Winter 2026 · Atelier Release
          </p>
          <h1
            className="mt-3 font-display text-4xl sm:text-6xl font-normal leading-[1.06] max-w-2xl"
            style={{ textWrap: 'balance' }}
          >
            Architectural Forms in Wool, Cashmere, and Calfskin
          </h1>
          <p className="mt-4 text-sm sm:text-base text-white/85 max-w-xl leading-relaxed">
            Tailored silhouettes and permanent wardrobe foundations crafted with
            restraint, proportion, and tactile precision.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-white text-[#111111] text-sm font-medium hover:bg-zinc-100 transition-colors"
            >
              <span>Explore Catalogue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop?new=1')}
              className="px-6 py-3.5 border border-white/60 text-white text-sm font-medium hover:bg-white/10 transition-colors"
            >
              New Arrivals
            </button>
          </div>
        </div>
      </section>

      {/* 2. Curated Featured Collection Grid (3-column editorial grid) */}
      <section className="max-w-[1320px] mx-auto px-6 pt-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-zinc-200">
          <div>
            <p className="text-xs tracking-widest uppercase text-zinc-500">
              Curated Selection
            </p>
            <h2 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#111111]">
              Featured Pieces &amp; New Arrivals
            </h2>
          </div>
          <a
            href="/shop"
            onClick={(e) => {
              e.preventDefault();
              navigate('/shop');
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#111111] hover:underline underline-offset-4 shrink-0"
          >
            <span>View Full Catalogue</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        {loading ? (
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
            {[1, 2, 3].map((n) => (
              <div key={n} className="animate-pulse">
                <div className="aspect-[3/4] bg-zinc-100" />
                <div className="mt-4 h-3 w-24 bg-zinc-100" />
                <div className="mt-2 h-4 w-48 bg-zinc-100" />
                <div className="mt-2 h-4 w-20 bg-zinc-100" />
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* 3. Editorial Story & Collections Split */}
      <section className="max-w-[1320px] mx-auto px-6 pt-24">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          <div className="border border-zinc-200 bg-[#F7F7F7] p-8 sm:p-12 flex flex-col justify-between">
            <div>
              <p className="text-xs tracking-widest uppercase text-zinc-500">
                Seasonal Collections
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-medium text-[#111111] leading-tight">
                {secondaryCollection?.name || 'Architectural Tailoring'}
              </h2>
              <p className="mt-4 text-sm sm:text-base text-zinc-600 leading-relaxed max-w-md">
                {secondaryCollection?.description ||
                  'Precision-cut suiting and wide-leg trousers engineered for effortless drape across every season.'}
              </p>
              <div className="mt-8 pt-6 border-t border-zinc-200 grid grid-cols-2 gap-6 text-sm">
                <div>
                  <span className="text-xs text-zinc-500 block">Outerwear &amp; Knits</span>
                  <button
                    type="button"
                    onClick={() => navigate('/shop?category=clothing')}
                    className="mt-1 font-medium text-[#111111] hover:underline underline-offset-4"
                  >
                    Shop Clothing →
                  </button>
                </div>
                <div>
                  <span className="text-xs text-zinc-500 block">Leather &amp; Footwear</span>
                  <button
                    type="button"
                    onClick={() => navigate('/shop?category=bags')}
                    className="mt-1 font-medium text-[#111111] hover:underline underline-offset-4"
                  >
                    Shop Bags &amp; Shoes →
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-zinc-200 flex items-center justify-between text-xs text-zinc-500">
              <span>Complimentary standard shipping over $350</span>
              <span>Promotion code: NOVA15 (15% off $200+)</span>
            </div>
          </div>

          <div className="relative min-h-[380px] bg-zinc-100 border border-zinc-200 overflow-hidden">
            <img
              src={
                secondaryCollection?.hero_image ||
                primaryCollection?.hero_image ||
                '/src/assets/images/nova_trousers_charcoal_1796642039786.jpg'
              }
              alt="Architectural Tailoring Lookbook"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 p-8 bg-gradient-to-t from-black/70 via-black/25 to-transparent text-white flex items-end justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-widest text-white/80">
                  Atelier Series
                </p>
                <p className="mt-1 font-display text-2xl">
                  Explore Seasonal Archive &amp; Tailoring
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/shop?sale=1')}
                className="px-5 py-2.5 bg-white text-[#111111] text-xs font-medium hover:bg-zinc-100 transition-colors shrink-0"
              >
                View Archive
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
