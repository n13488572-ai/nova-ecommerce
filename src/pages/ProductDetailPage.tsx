import { Heart, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { ProductCard } from '../components/ProductCard';
import { Alert, Button, TextField } from '../components/ui';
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
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [variantWarning, setVariantWarning] = useState('');

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    setActiveImage('');
    setFailedImages({});
    setSelectedColor('');
    setSelectedSize('');
    setVariantWarning('');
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
    setVariantWarning('');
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
    if (!activeVariant) {
      setVariantWarning('Select an available color and size before adding to bag.');
      return;
    }
    if (activeVariant.stock_quantity < 1) {
      setVariantWarning('This size and color is currently out of stock.');
      return;
    }
    setVariantWarning('');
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
      <main className="max-w-[1320px] mx-auto px-5 sm:px-8 py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 animate-pulse">
          <div className="lg:col-span-7 aspect-[3/4] rounded-3xl bg-[#EFECE6]" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-4 w-32 rounded-full bg-[#EFECE6]" />
            <div className="h-10 w-72 rounded-full bg-[#EFECE6]" />
            <div className="h-6 w-24 rounded-full bg-[#EFECE6]" />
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
  const outOfStock = !activeVariant || activeVariant.stock_quantity < 1;

  return (
    <>
      <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-8 pb-28 lg:pb-20">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="pb-6 text-xs text-[#6E6961] flex items-center gap-2"
        >
          <a
            href="/shop"
            onClick={(e) => {
              e.preventDefault();
              navigate('/shop');
            }}
            className="hover:text-[#141311] transition-colors"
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
            className="hover:text-[#141311] transition-colors"
          >
            {product.category_name}
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#141311] font-medium">{product.name}</span>
        </nav>

        {/* Contiguous PDP Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="aspect-[3/4] rounded-3xl bg-[#EFECE6] ring-1 ring-black/[0.06] overflow-hidden">
              {activeImage && !failedImages[activeImage] ? (
                <img
                  src={activeImage}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [activeImage]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <span className="font-display text-3xl tracking-widest text-[#6E6961]">
                    NOVA
                  </span>
                  <span className="mt-2 text-xs text-[#6E6961]">{product.name}</span>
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
                    className={`aspect-[3/4] rounded-2xl border overflow-hidden cursor-pointer bg-[#EFECE6] transition-all ${
                      activeImage === img.image_url
                        ? 'border-[#141311] ring-1 ring-[#141311]'
                        : 'border-[#E5E0D8] opacity-75 hover:opacity-100'
                    }`}
                  >
                    {!failedImages[img.image_url] ? (
                      <img
                        src={img.image_url}
                        alt={img.alt_text || product.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [img.image_url]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] tracking-widest text-[#8C857B]">
                        NOVA
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sticky Purchase Console */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 rounded-3xl border border-[#E5E0D8] bg-white p-7 sm:p-9 space-y-7 shadow-2xs">
            <div>
              <p className="text-xs text-[#6E6961]">
                {product.collection_name || product.category_name}
                {product.is_new_arrival === 1 ? ' · New Arrival' : ''}
              </p>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-medium text-[#141311] leading-tight">
                {product.name}
              </h1>
              <div className="mt-3 flex items-baseline gap-3 tabular-nums">
                <span className="text-xl font-semibold text-[#141311]">
                  {formatPrice(unitPrice)}
                </span>
                {onSale && (
                  <span className="text-sm text-[#9A948B] line-through">
                    {formatPrice(product.base_price_cents)}
                  </span>
                )}
              </div>
            </div>

            <p className="text-sm text-[#5C574F] leading-relaxed">
              {product.description}
            </p>

            {/* Color Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#141311]">
                  Color: {selectedColor}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {colors.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => handleSelectColor(c.name)}
                    aria-label={`Select color ${c.name}`}
                    aria-pressed={selectedColor === c.name}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      selectedColor === c.name
                        ? 'border-[#141311] bg-[#141311] text-[#FAF9F7]'
                        : 'border-[#DED8CE] bg-[#FAF9F7] text-[#141311] hover:border-[#141311]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full ring-1 ring-black/20"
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
                <span className="font-medium text-[#141311]">
                  Size: {selectedSize}
                </span>
                {activeVariant && (
                  <span className="font-mono text-[#6E6961]">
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
                        setVariantWarning('');
                        setQuantity(1);
                      }}
                      aria-pressed={active}
                      className={`py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#141311] bg-[#141311] text-[#FAF9F7]'
                          : out
                            ? 'border-[#E5E0D8] text-[#A59F96] line-through bg-[#FAF9F7]'
                            : 'border-[#DED8CE] text-[#141311] hover:border-[#141311]'
                      }`}
                    >
                      {v.size}
                    </button>
                  );
                })}
              </div>
              {activeVariant && (
                <p className="text-xs text-[#6E6961] tabular-nums">
                  {activeVariant.stock_quantity > 0
                    ? `${activeVariant.stock_quantity} in stock for ${selectedColor} / ${selectedSize}`
                    : 'Currently out of stock in this size and color'}
                </p>
              )}
            </div>

            {variantWarning && <Alert tone="warning">{variantWarning}</Alert>}

            {/* Quantity & Actions */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3">
                <label htmlFor="pdp-qty" className="text-xs font-medium text-[#5C574F]">
                  Quantity
                </label>
                <NovaSelect
                  id="pdp-qty"
                  aria-label="Quantity"
                  value={String(quantity)}
                  disabled={outOfStock}
                  onChange={(val) => setQuantity(Number(val))}
                  options={Array.from(
                    { length: Math.min(10, Math.max(1, activeVariant?.stock_quantity || 1)) },
                    (_, i) => {
                      const n = String(i + 1);
                      return { value: n, label: n };
                    },
                  )}
                  className="text-xs tabular-nums min-w-[78px]"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  loading={adding}
                  disabled={outOfStock}
                  onClick={() => void handleAdd()}
                  className="flex-1"
                >
                  {outOfStock
                    ? 'Out of Stock'
                    : adding
                      ? 'Adding to Bag...'
                      : 'Add to Bag'}
                </Button>

                <button
                  type="button"
                  onClick={() => void toggleWishlist(product.id)}
                  aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                  className="w-12 h-12 rounded-full border border-[#DED8CE] hover:border-[#141311] bg-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Heart
                    className="w-4 h-4 text-[#141311]"
                    fill={saved ? '#141311' : 'none'}
                    strokeWidth={1.6}
                  />
                </button>
              </div>
            </div>

            {/* Composition & Care */}
            {product.material_care && (
              <div className="pt-6 border-t border-[#E5E0D8] space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#141311]">
                  Composition &amp; Care
                </h2>
                <p className="text-xs text-[#5C574F] leading-relaxed">
                  {product.material_care}
                </p>
                <p className="text-xs text-[#6E6961]">
                  Complimentary courier delivery on orders over $350.00.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Reviews Section */}
        <section className="mt-24 pt-12 border-t border-[#E5E0D8] grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5">
            <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
              Client Impressions
            </p>
            <h2 className="mt-2 font-display text-3xl font-medium text-[#141311]">
              Reviews ({reviews.length})
            </h2>

            {user ? (
              <form
                onSubmit={(e) => void handleSubmitReview(e)}
                className="mt-6 space-y-4 rounded-2xl border border-[#E5E0D8] p-6 bg-[#F2EFEA]"
              >
                <h3 className="text-sm font-semibold text-[#141311]">
                  Write a Review
                </h3>
                <div>
                  <label htmlFor="review-rating" className="block text-xs text-[#5C574F] mb-1.5">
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
                <TextField
                  id="review-title"
                  label="Headline"
                  required
                  minLength={3}
                  maxLength={100}
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder="Fit, fabric, and finish"
                />
                <div>
                  <label htmlFor="review-body" className="block text-xs font-medium text-[#3F3B36] mb-1.5">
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
                    className="w-full px-4 py-2.5 rounded-xl border border-[#DED8CE] bg-white text-sm text-[#141311] focus:border-[#141311] focus:outline-none transition-colors"
                  />
                </div>
                <Button type="submit" size="sm" loading={submittingReview}>
                  {submittingReview ? 'Publishing...' : 'Publish Review'}
                </Button>
              </form>
            ) : (
              <p className="mt-4 text-sm text-[#6E6961]">
                <a
                  href="/login"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/login?next=${encodeURIComponent(`/product/${product.slug}`)}`);
                  }}
                  className="text-[#141311] font-medium underline underline-offset-4"
                >
                  Sign in
                </a>{' '}
                to share your experience with this piece.
              </p>
            )}
          </div>

          <div className="lg:col-span-7 space-y-6">
            {reviews.length === 0 ? (
              <p className="text-sm text-[#6E6961]">
                No reviews have been published for this piece yet.
              </p>
            ) : (
              reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="rounded-2xl border border-[#E5E0D8] bg-white p-6"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-1 text-[#141311]" aria-label={`${rev.rating} out of 5 stars`}>
                      {Array.from({ length: rev.rating }).map((_, idx) => (
                        <Star key={idx} className="w-3.5 h-3.5 fill-[#141311]" />
                      ))}
                    </div>
                    <span className="text-xs text-[#6E6961]">
                      {rev.author_name}
                      {rev.is_verified_purchase === 1 ? ' · Verified Purchase' : ''}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-semibold text-[#141311]">
                    {rev.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-[#5C574F] leading-relaxed">
                    {rev.body}
                  </p>
                </article>
              ))
            )}
          </div>
        </section>

        {/* Related Products */}
        {related.length > 0 && (
          <section className="mt-20 pt-12 border-t border-[#E5E0D8]">
            <h2 className="font-display text-3xl font-medium text-[#141311] mb-8">
              Complementary Pieces
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-12">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Sticky Mobile Action Bar */}
      <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-md border-t border-[#E5E0D8] px-5 py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#141311] truncate">{product.name}</p>
          <p className="text-xs text-[#6E6961] tabular-nums">
            {formatPrice(unitPrice)} · {selectedColor} / {selectedSize}
          </p>
        </div>
        <Button
          size="sm"
          loading={adding}
          disabled={outOfStock}
          onClick={() => void handleAdd()}
          className="shrink-0"
        >
          {outOfStock ? 'Out of Stock' : adding ? 'Adding...' : 'Add to Bag'}
        </Button>
      </div>
    </>
  );
}
