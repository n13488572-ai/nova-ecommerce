import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { ProductCard } from '../components/ProductCard';
import { Button, ProductGridSkeleton } from '../components/ui';
import { useStore } from '../context/StoreContext';
import type { Product } from '../types';

const HERO_IMAGE = '/src/assets/images/nova_hero_editorial_1796642039088.jpg';
const LOOKBOOK_IMAGE = '/src/assets/images/nova_campaign_lookbook_1796998484579.jpg';
const ATELIER_IMAGE = '/src/assets/images/nova_atelier_craft_1796998484918.jpg';

export function HomePage() {
  const { navigate, collections } = useStore();
  const [featuredProducts, setFeaturedProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [lookbookImgFailed, setLookbookImgFailed] = useState(false);
  const [atelierImgFailed, setAtelierImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ products: Product[] }>('/api/products?featured=1&pageSize=6')
      .then((res) => {
        if (active) setFeaturedProducts(res.products);
      })
      .catch(() => {
        if (active) setFeaturedProducts([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const secondaryCollection = collections[1];

  return (
    <main>
      {/* 1. Architectural Editorial Split Hero */}
      <section className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-6 sm:pt-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch min-h-[560px] lg:min-h-[620px]">
          {/* Left Editorial Statement Panel */}
          <div className="lg:col-span-6 rounded-3xl bg-[#F2EFEA] border border-[#E5E0D8] p-8 sm:p-12 lg:p-14 flex flex-col justify-between">
            <div>
              <p className="text-xs tracking-[0.2em] uppercase text-[#6E6961]">
                Autumn / Winter 2026 · Atelier Release
              </p>
              <h1
                className="mt-5 font-display text-4xl sm:text-5xl xl:text-[56px] font-medium text-[#141311] leading-[1.05]"
                style={{ textWrap: 'balance' }}
              >
                Architectural Forms in Wool, Cashmere, and Calfskin
              </h1>
              <p className="mt-5 text-sm sm:text-base text-[#5C574F] max-w-lg leading-relaxed">
                Tailored silhouettes and permanent wardrobe foundations crafted with
                restraint, balanced proportion, and tactile precision.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => navigate('/shop')}
                >
                  <span>Explore Catalogue</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => navigate('/shop?new=1')}
                >
                  New Arrivals
                </Button>
              </div>
            </div>

            <div className="mt-12 pt-6 border-t border-[#DED8CE] grid grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[#8C857B] block">Outerwear</span>
                <span className="mt-1 font-medium text-[#141311] block">
                  Double-Faced Wool
                </span>
              </div>
              <div>
                <span className="text-[#8C857B] block">Leather Goods</span>
                <span className="mt-1 font-medium text-[#141311] block">
                  Italian Calfskin
                </span>
              </div>
              <div>
                <span className="text-[#8C857B] block">Courier Delivery</span>
                <span className="mt-1 font-medium text-[#141311] block">
                  Free Over $350
                </span>
              </div>
            </div>
          </div>

          {/* Right Unobstructed Campaign Visual */}
          <div className="lg:col-span-6 relative min-h-[420px] lg:min-h-full rounded-3xl bg-[#EFECE6] overflow-hidden ring-1 ring-black/[0.06]">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE}
                alt="NOVA Autumn Winter 2026 Tailored Overcoat Campaign"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover object-[50%_15%]"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#EFECE6] via-[#E5E0D8] to-[#D6CFC4]" />
            )}
            <div
              className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/65 via-black/25 to-transparent pointer-events-none"
              aria-hidden="true"
            />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex items-end justify-between gap-4 text-[#FAF9F7]">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-white/75">
                  Campaign Silhouette
                </p>
                <p className="mt-1 text-sm sm:text-base font-medium">
                  Gallery Wool Coat &amp; Pleated Trousers
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/shop?featured=1')}
                className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-md text-[#141311] hover:bg-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <span>Lookbook</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Curated Featured Collection Grid */}
      <section className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-20 sm:pt-24">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-[#E5E0D8]">
          <div>
            <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
              Curated Selection
            </p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-medium text-[#141311]">
              Featured Silhouettes
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/shop')}
            className="self-start sm:self-auto"
          >
            <span>View Full Catalogue</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>

        <div className="mt-10">
          {loading ? (
            <ProductGridSkeleton count={6} />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-12">
              {featuredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Atelier Craftsmanship & Seasonal Lookbook Triptych */}
      <section className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-24 pb-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 rounded-3xl border border-[#E5E0D8] bg-[#F2EFEA] p-8 sm:p-11 flex flex-col justify-between">
            <div>
              <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
                Seasonal Archive
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-medium text-[#141311] leading-tight">
                {secondaryCollection?.name || 'Architectural Tailoring'}
              </h2>
              <p className="mt-4 text-sm sm:text-base text-[#5C574F] leading-relaxed">
                {secondaryCollection?.description ||
                  'Precision-cut outerwear, sculptural knitwear, and Italian leather goods designed for enduring seasonal rotation.'}
              </p>

              <div className="mt-8 pt-6 border-t border-[#DED8CE] flex flex-wrap gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/shop?category=clothing')}
                >
                  Clothing
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/shop?category=shoes')}
                >
                  Shoes
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/shop?category=bags')}
                >
                  Bags
                </Button>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-[#DED8CE] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#6E6961]">
                <span className="block">Seasonal Archive Privileges</span>
                <span className="mt-0.5 font-mono text-[#141311] block">
                  Code NOVA15 · 15% off $200+
                </span>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/shop?sale=1')}
              >
                View Archive
              </Button>
            </div>
          </div>

          <div className="lg:col-span-4 relative min-h-[380px] rounded-3xl bg-[#EFECE6] ring-1 ring-black/[0.06] overflow-hidden">
            {!lookbookImgFailed ? (
              <img
                src={LOOKBOOK_IMAGE}
                alt="NOVA Architectural Tailoring Lookbook"
                referrerPolicy="no-referrer"
                onError={() => setLookbookImgFailed(true)}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display text-2xl tracking-widest text-[#6E6961]">
                NOVA LOOKBOOK
              </div>
            )}
            <div
              className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none"
              aria-hidden="true"
            />
            <div className="absolute inset-x-0 bottom-0 p-6 text-[#FAF9F7]">
              <p className="text-[11px] uppercase tracking-[0.18em] text-white/75">
                Atelier Series
              </p>
              <p className="mt-1 text-base font-medium">
                Slate Wool &amp; Ivory Merino
              </p>
            </div>
          </div>

          <div className="lg:col-span-3 relative min-h-[320px] rounded-3xl bg-[#EFECE6] ring-1 ring-black/[0.06] overflow-hidden">
            {!atelierImgFailed ? (
              <img
                src={ATELIER_IMAGE}
                alt="Milanese Atelier Craftsmanship Materials"
                referrerPolicy="no-referrer"
                onError={() => setAtelierImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display text-xl tracking-widest text-[#6E6961]">
                ATELIER
              </div>
            )}
            <div
              className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none"
              aria-hidden="true"
            />
            <div className="absolute inset-x-0 bottom-0 p-6 text-[#FAF9F7]">
              <p className="text-[11px] uppercase tracking-[0.18em] text-white/75">
                Material Study
              </p>
              <p className="mt-1 text-base font-medium">
                Camel Wool &amp; Calfskin
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
