import { Heart, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { NotFoundPage } from './NotFoundPage';
import {
  type Product,
  type ProductImage,
  type ProductVariant,
  type Review,
  formatPrice,
} from '../types';

interface ProductDetailResponse {
  product: Product;
  images: ProductImage[];
  variants: ProductVariant[];
  reviews: Review[];
  related: Product[];
}

export function ProductDetailPage({ slug }: { slug: string }) {
  const { navigate, addToCart, toggleWishlist, isInWishlist, user, notify } =
    useStore();

  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [activeImage, setActiveImage] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);

  // Review form state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    setActiveImage('');
    setSelectedColor('');
    setSelectedSize('');
    setLoading(true);
    setNotFound(false);

    apiRequest<ProductDetailResponse>(`/api/products/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setActiveImage(res.images[0]?.image_url || '');
        const firstInStock =
          res.variants.find((v) => v.stock_quantity > 0) || res.variants[0];
        if (firstInStock) {
          setSelectedColor(firstInStock.color_name);
          setSelectedSize(firstInStock.size);
        }
        setQuantity(1);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const colors = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Map(
        data.variants.map((v) => [
          v.color_name,
          { name: v.color_name, hex: v.color_hex },
        ]),
      ).values(),
    );
  }, [data]);

  const sizesForColor = useMemo(() => {
    if (!data) return [];
    return data.variants.filter((v) => v.color_name === selectedColor);
  }, [data, selectedColor]);

  const activeVariant = useMemo(() => {
    if (!data) return null;
    return (
      data.variants.find(
        (v) => v.color_name === selectedColor && v.size === selectedSize,
      ) ||
      sizesForColor[0] ||
      null
    );
  }, [data, selectedColor, selectedSize, sizesForColor]);

  const handleSelectColor = (colorName: string) => {
    setSelectedColor(colorName);
    if (!data) return;
    const matchingImage = data.images.find(
      (img) => img.color_name?.toLowerCase() === colorName.toLowerCase(),
    );
    if (matchingImage) {
      setActiveImage(matchingImage.image_url);
    }
    const variantsInColor = data.variants.filter(
      (v) => v.color_name === colorName,
    );
    const keepSize = variantsInColor.find((v) => v.size === selectedSize);
    if (!keepSize && variantsInColor[0]) {
      setSelectedSize(variantsInColor[0].size);
    }
    setQuantity(1);
  };

  const handleAdd = async () => {
    if (!activeVariant || activeVariant.stock_quantity < 1) return;
    setAdding(true);
    await addToCart(activeVariant.id, quantity);
    setAdding(false);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSubmittingReview(true);
    try {
      const res = await apiRequest<{ review: Review }>(
        `/api/products/${data.product.slug}/reviews`,
        {
          method: 'POST',
          body: JSON.stringify({
            rating: reviewRating,
            title: reviewTitle,
            body: reviewBody,
          }),
        },
      );
      setData((prev) =>
        prev ? { ...prev, reviews: [res.review, ...prev.reviews] } : prev,
      );
      setReviewTitle('');
      setReviewBody('');
      notify('Thank you. Your review has been published.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to submit review.',
        'error',
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <main className="max-w-[1320px] mx-auto px-6 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 animate-pulse">
          <div className="lg:col-span-7 aspect-[3/4] bg-zinc-100" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-4 w-32 bg-zinc-100" />
            <div className="h-10 w-72 bg-zinc-100" />
            <div className="h-6 w-24 bg-zinc-100" />
          </div>
        </div>
      </main>
    );
  }

  if (notFound || !data) {
    return <NotFoundPage />;
  }

  const { product, images, reviews, related } = data;
  const saved = isInWishlist(product.id);
  const unitPrice =
    activeVariant?.price_override_cents ??
    product.sale_price_cents ??
    product.base_price_cents;
  const onSale = unitPrice < product.base_price_cents;

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-8 pb-20">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="pb-6 text-xs text-zinc-500 flex items-center gap-2">
        <a
          href="/shop"
          onClick={(e) => {
            e.preventDefault();
            navigate('/shop');
          }}
          className="hover:text-[#111111]"
        >
          Shop
        </a>
        <span aria-hidden="true">/</span>
        <a
          href={`/shop?category=${product.category_slug}`}
          onClick={(e) => {
            e.preventDefault();
            navigate(`/shop?category=${product.category_slug}`);
          }}
          className="hover:text-[#111111]"
        >
          {product.category_name}
        </a>
        <span aria-hidden="true">/</span>
        <span className="text-[#111111]">{product.name}</span>
      </nav>

      {/* Contiguous PDP Layout: Sticky Gallery Left, Purchase Module Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="aspect-[3/4] bg-[#F5F5F4] border border-zinc-200/70 overflow-hidden">
            {activeImage ? (
              <img
                src={activeImage}
                alt={product.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display text-3xl tracking-widest text-zinc-400">
                NOVA
              </div>
            )}
          </div>

          {images.length > 1 && (
            <div className="grid grid-cols-4 gap-3">
              {images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setActiveImage(img.image_url)}
                  aria-label={`View image: ${img.alt_text || product.name}`}
                  className={`aspect-[3/4] border overflow-hidden ${
                    activeImage === img.image_url
                      ? 'border-[#111111]'
                      : 'border-zinc-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={img.image_url}
                    alt={img.alt_text || product.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Purchase Module */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-7">
          <div>
            <p className="text-xs text-zinc-500">
              {product.collection_name || product.category_name}
              {product.is_new_arrival === 1 ? ' · New Arrival' : ''}
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-medium text-[#111111] leading-tight">
              {product.name}
            </h1>
            <div className="mt-3 flex items-baseline gap-3 tabular-nums">
              <span className="text-xl font-medium text-[#111111]">
                {formatPrice(unitPrice)}
              </span>
              {onSale && (
                <span className="text-sm text-zinc-400 line-through">
                  {formatPrice(product.base_price_cents)}
                </span>
              )}
            </div>
          </div>

          <p className="text-sm text-zinc-600 leading-relaxed">
            {product.description}
          </p>

          {/* Color Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#111111]">
                Color: {selectedColor}
              </span>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {colors.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => handleSelectColor(c.name)}
                  aria-label={`Select color ${c.name}`}
                  aria-pressed={selectedColor === c.name}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 border text-xs transition-colors ${
                    selectedColor === c.name
                      ? 'border-[#111111] bg-[#111111] text-white'
                      : 'border-zinc-300 bg-white text-[#111111] hover:border-[#111111]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-zinc-400"
                    style={{ backgroundColor: c.hex }}
                  />
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Size Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#111111]">
                Size: {selectedSize}
              </span>
              {activeVariant && (
                <span className="font-mono text-zinc-500">
                  SKU {activeVariant.sku}
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {sizesForColor.map((v) => {
                const out = v.stock_quantity === 0;
                const active = v.size === selectedSize;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSelectedSize(v.size);
                      setQuantity(1);
                    }}
                    aria-pressed={active}
                    className={`py-2.5 text-xs font-medium border transition-colors ${
                      active
                        ? 'border-[#111111] bg-[#111111] text-white'
                        : out
                          ? 'border-zinc-200 text-zinc-400 line-through bg-zinc-50'
                          : 'border-zinc-300 text-[#111111] hover:border-[#111111]'
                    }`}
                  >
                    {v.size}
                  </button>
                );
              })}
            </div>
            {activeVariant && (
              <p className="text-xs text-zinc-500 tabular-nums">
                {activeVariant.stock_quantity > 0
                  ? `${activeVariant.stock_quantity} in stock for ${selectedColor} / ${selectedSize}`
                  : 'Currently out of stock in this size and color'}
              </p>
            )}
          </div>

          {/* Quantity & Actions */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3">
              <label htmlFor="pdp-qty" className="text-xs font-medium text-zinc-600">
                Quantity
              </label>
              <NovaSelect
                id="pdp-qty"
                aria-label="Quantity"
                value={String(quantity)}
                disabled={!activeVariant || activeVariant.stock_quantity === 0}
                onChange={(val) => setQuantity(Number(val))}
                options={Array.from(
                  { length: Math.min(10, Math.max(1, activeVariant?.stock_quantity || 1)) },
                  (_, i) => {
                    const n = String(i + 1);
                    return { value: n, label: n };
                  },
                )}
                className="text-xs tabular-nums min-w-[76px]"
              />
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                disabled={
                  adding || !activeVariant || activeVariant.stock_quantity < 1
                }
                onClick={() => void handleAdd()}
                className="flex-1 py-3.5 px-6 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 disabled:bg-zinc-300 disabled:cursor-not-allowed transition-colors"
              >
                {!activeVariant || activeVariant.stock_quantity < 1
                  ? 'Out of Stock'
                  : adding
                    ? 'Adding to Bag...'
                    : 'Add to Bag'}
              </button>

              <button
                type="button"
                onClick={() => void toggleWishlist(product.id)}
                aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                className="px-4 border border-zinc-300 hover:border-[#111111] flex items-center justify-center"
              >
                <Heart
                  className="w-4 h-4"
                  fill={saved ? '#111111' : 'none'}
                  strokeWidth={1.6}
                />
              </button>
            </div>
          </div>

          {/* Composition & Care */}
          {product.material_care && (
            <div className="pt-6 border-t border-zinc-200">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#111111]">
                Composition &amp; Care
              </h2>
              <p className="mt-2 text-xs text-zinc-600 leading-relaxed">
                {product.material_care}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Reviews Section */}
      <section className="mt-24 pt-12 border-t border-zinc-200 grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-5">
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            Client Impressions
          </p>
          <h2 className="mt-1.5 font-display text-3xl text-[#111111]">
            Reviews ({reviews.length})
          </h2>

          {user ? (
            <form onSubmit={(e) => void handleSubmitReview(e)} className="mt-6 space-y-4 border border-zinc-200 p-6 bg-[#F7F7F7]">
              <h3 className="text-sm font-medium text-[#111111]">
                Write a Review
              </h3>
              <div>
                <label htmlFor="review-rating" className="block text-xs text-zinc-600 mb-1">
                  Rating
                </label>
                <NovaSelect
                  id="review-rating"
                  aria-label="Rating"
                  value={String(reviewRating)}
                  onChange={(val) => setReviewRating(Number(val))}
                  options={[
                    { value: '5', label: '5 — Exceptional' },
                    { value: '4', label: '4 — Very Good' },
                    { value: '3', label: '3 — Satisfactory' },
                    { value: '2', label: '2 — Fair' },
                    { value: '1', label: '1 — Poor' },
                  ]}
                  className="w-full text-sm"
                />
              </div>
              <div>
                <label htmlFor="review-title" className="block text-xs text-zinc-600 mb-1">
                  Headline
                </label>
                <input
                  id="review-title"
                  type="text"
                  required
                  minLength={3}
                  maxLength={100}
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder="Fit, fabric, and finish"
                  className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
                />
              </div>
              <div>
                <label htmlFor="review-body" className="block text-xs text-zinc-600 mb-1">
                  Commentary
                </label>
                <textarea
                  id="review-body"
                  required
                  minLength={10}
                  maxLength={1000}
                  rows={3}
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  placeholder="Share sizing notes and fabric impressions..."
                  className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submittingReview}
                className="px-5 py-2.5 bg-[#111111] text-white text-xs font-medium hover:bg-zinc-800 disabled:opacity-50"
              >
                {submittingReview ? 'Publishing...' : 'Publish Review'}
              </button>
            </form>
          ) : (
            <p className="mt-4 text-sm text-zinc-500">
              <a
                href="/login"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/login');
                }}
                className="text-[#111111] underline underline-offset-4"
              >
                Sign in
              </a>{' '}
              to share your experience with this piece.
            </p>
          )}
        </div>

        <div className="lg:col-span-7 space-y-6">
          {reviews.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No reviews have been published for this piece yet.
            </p>
          ) : (
            reviews.map((rev) => (
              <article
                key={rev.id}
                className="pb-6 border-b border-zinc-200 last:border-b-0"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-1 text-[#111111]" aria-label={`${rev.rating} out of 5 stars`}>
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="w-3.5 h-3.5 fill-[#111111]" />
                    ))}
                  </div>
                  <span className="text-xs text-zinc-500">
                    {rev.author_name}
                    {rev.is_verified_purchase === 1 ? ' · Verified Purchase' : ''}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-[#111111]">
                  {rev.title}
                </h3>
                <p className="mt-1.5 text-sm text-zinc-600 leading-relaxed">
                  {rev.body}
                </p>
              </article>
            ))
          )}
        </div>
      </section>

      {/* Related Products */}
      {related.length > 0 && (
        <section className="mt-20 pt-12 border-t border-zinc-200">
          <h2 className="font-display text-3xl text-[#111111] mb-8">
            Complementary Pieces
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
