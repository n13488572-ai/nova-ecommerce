import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { ProductCard } from '../components/ProductCard';
import { Button, EmptyState, ProductGridSkeleton } from '../components/ui';
import { useStore } from '../context/StoreContext';
import type { Product } from '../types';

interface PaginationInfo {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export function ShopPage() {
  const { route, navigate, categories, collections } = useStore();
  const searchParams = new URLSearchParams(route.split('?')[1] || '');

  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [category, setCategory] = useState(
    () => searchParams.get('category') || 'all',
  );
  const [collection, setCollection] = useState(
    () => searchParams.get('collection') || 'all',
  );
  const [sizeFilter, setSizeFilter] = useState(
    () => searchParams.get('size') || '',
  );
  const [onlyNew, setOnlyNew] = useState(
    () => searchParams.get('new') === '1',
  );
  const [onlySale, setOnlySale] = useState(
    () => searchParams.get('sale') === '1',
  );
  const [onlyFeatured, setOnlyFeatured] = useState(
    () => searchParams.get('featured') === '1',
  );
  const [sort, setSort] = useState(() => searchParams.get('sort') || 'featured');
  const [page, setPage] = useState(() => Number(searchParams.get('page') || 1));

  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    pageSize: 6,
    totalItems: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sp = new URLSearchParams(route.split('?')[1] || '');
    setQuery(sp.get('q') || '');
    setCategory(sp.get('category') || 'all');
    setCollection(sp.get('collection') || 'all');
    setSizeFilter(sp.get('size') || '');
    setOnlyNew(sp.get('new') === '1');
    setOnlySale(sp.get('sale') === '1');
    setOnlyFeatured(sp.get('featured') === '1');
    setSort(sp.get('sort') || 'featured');
    setPage(Number(sp.get('page') || 1));
  }, [route]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (category !== 'all') params.set('category', category);
    if (collection !== 'all') params.set('collection', collection);
    if (sizeFilter) params.set('size', sizeFilter);
    if (onlyNew) params.set('new', '1');
    if (onlySale) params.set('sale', '1');
    if (onlyFeatured) params.set('featured', '1');
    params.set('sort', sort);
    params.set('page', String(page));
    params.set('pageSize', '6');

    apiRequest<{ products: Product[]; pagination: PaginationInfo }>(
      `/api/products?${params.toString()}`,
    )
      .then((res) => {
        if (!active) return;
        setProducts(res.products);
        setPagination(res.pagination);
      })
      .catch(() => {
        if (active) {
          setProducts([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, category, collection, sizeFilter, onlyNew, onlySale, onlyFeatured, sort, page]);

  const resetFilters = () => {
    setQuery('');
    setCategory('all');
    setCollection('all');
    setSizeFilter('');
    setOnlyNew(false);
    setOnlySale(false);
    setOnlyFeatured(false);
    setSort('featured');
    setPage(1);
    navigate('/shop');
  };

  const hasFilters =
    query.trim() !== '' ||
    category !== 'all' ||
    collection !== 'all' ||
    sizeFilter !== '' ||
    onlyNew ||
    onlySale ||
    onlyFeatured;

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-10 pb-16">
      {/* Editorial Header */}
      <div className="pb-8 border-b border-[#E5E0D8] flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            NOVA Catalogue
          </p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl font-medium text-[#141311]">
            {category === 'all'
              ? 'All Silhouettes'
              : categories.find((c) => c.slug === category)?.name || 'Catalogue'}
          </h1>
        </div>

        {/* Soft Search Input */}
        <div className="relative w-full md:w-84">
          <Search className="w-4 h-4 text-[#8C857B] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="catalogue-search" className="sr-only">
            Search catalogue
          </label>
          <input
            id="catalogue-search"
            type="text"
            role="searchbox"
            aria-label="Search catalogue"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search coats, merino, boots..."
            className="w-full pl-11 pr-10 py-2.5 rounded-full border border-[#DED8CE] text-sm bg-white text-[#141311] placeholder:text-[#9A948B] focus:border-[#141311] focus:outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#6E6961] hover:text-[#141311] hover:bg-[#EFECE6] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Category Bar & Filter Controls */}
      <div className="py-5 border-b border-[#E5E0D8] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#EFECE6] self-start"
          role="group"
          aria-label="Category filter"
        >
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
              category === 'all'
                ? 'bg-[#141311] text-[#FAF9F7] shadow-xs'
                : 'text-[#5C574F] hover:text-[#141311]'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setCategory(cat.slug);
                setPage(1);
              }}
              className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                category === cat.slug
                  ? 'bg-[#141311] text-[#FAF9F7] shadow-xs'
                  : 'text-[#5C574F] hover:text-[#141311]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setOnlyNew((prev) => !prev);
              setPage(1);
            }}
            className={`px-4 py-2 rounded-full text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer ${
              onlyNew
                ? 'border-[#141311] bg-[#141311] text-[#FAF9F7]'
                : 'border-[#DED8CE] bg-white text-[#4F4A43] hover:border-[#141311]'
            }`}
          >
            New Arrivals
          </button>
          <button
            type="button"
            onClick={() => {
              setOnlySale((prev) => !prev);
              setPage(1);
            }}
            className={`px-4 py-2 rounded-full text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer ${
              onlySale
                ? 'border-[#141311] bg-[#141311] text-[#FAF9F7]'
                : 'border-[#DED8CE] bg-white text-[#4F4A43] hover:border-[#141311]'
            }`}
          >
            On Sale
          </button>

          <label htmlFor="collection-select" className="sr-only">
            Filter by collection
          </label>
          <NovaSelect
            id="collection-select"
            aria-label="Filter by collection"
            value={collection}
            onChange={(val) => {
              setCollection(val);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Collections' },
              ...collections.map((col) => ({
                value: col.slug,
                label: col.name,
              })),
            ]}
            className="text-xs min-w-[148px]"
          />

          <label htmlFor="size-select" className="sr-only">
            Filter by size
          </label>
          <NovaSelect
            id="size-select"
            aria-label="Filter by size"
            value={sizeFilter}
            onChange={(val) => {
              setSizeFilter(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Sizes' },
              ...['XS', 'S', 'M', 'L', '34', '36', '38', '40', 'One Size'].map(
                (s) => ({ value: s, label: `Size ${s}` }),
              ),
            ]}
            className="text-xs min-w-[118px]"
          />

          <label htmlFor="sort-select" className="sr-only">
            Sort products
          </label>
          <NovaSelect
            id="sort-select"
            aria-label="Sort products"
            value={sort}
            onChange={(val) => {
              setSort(val);
              setPage(1);
            }}
            align="right"
            options={[
              { value: 'featured', label: 'Sort: Featured' },
              { value: 'newest', label: 'Sort: Newest' },
              { value: 'price_asc', label: 'Price: Low to High' },
              { value: 'price_desc', label: 'Price: High to Low' },
            ]}
            className="text-xs min-w-[154px]"
          />
        </div>
      </div>

      {/* Result Count */}
      <div className="py-5 flex items-center justify-between text-xs text-[#6E6961]">
        <span className="tabular-nums">
          {pagination.totalItems} piece{pagination.totalItems === 1 ? '' : 's'} shown
        </span>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-[#141311] font-medium hover:opacity-75 underline underline-offset-4 cursor-pointer"
          >
            Clear all filters
          </button>
        )}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="mt-2">
          <ProductGridSkeleton count={6} />
        </div>
      ) : products.length === 0 ? (
        <div className="my-12">
          <EmptyState
            title="No pieces match your current selection"
            description="Adjust your search terms or reset filters to explore the full NOVA collection."
            actionLabel="Reset Filters"
            onAction={resetFilters}
          />
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-12">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <nav
          className="mt-16 pt-8 border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-4"
          aria-label="Catalogue pagination"
        >
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: pagination.totalPages }, (_, i) => i + 1).map((pNum) => (
              <button
                key={pNum}
                type="button"
                aria-current={pNum === pagination.page ? 'page' : undefined}
                onClick={() => setPage(pNum)}
                className={`w-9 h-9 rounded-full text-xs font-medium tabular-nums border transition-colors cursor-pointer ${
                  pNum === pagination.page
                    ? 'border-[#141311] bg-[#141311] text-[#FAF9F7]'
                    : 'border-[#DED8CE] bg-white text-[#5C574F] hover:border-[#141311]'
                }`}
              >
                {pNum}
              </button>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
          >
            Next
          </Button>
        </nav>
      )}
    </main>
  );
}
