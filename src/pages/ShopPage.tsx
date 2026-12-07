import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import { ProductCard } from '../components/ProductCard';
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

  // Sync URL query params into local filters when route changes externally (e.g. footer/navbar clicks)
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
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-16">
      <div className="pb-8 border-b border-zinc-200 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            NOVA Catalogue
          </p>
          <h1 className="mt-1.5 font-display text-4xl sm:text-5xl font-medium text-[#111111]">
            {category === 'all'
              ? 'All Silhouettes'
              : categories.find((c) => c.slug === category)?.name || 'Catalogue'}
          </h1>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
            className="w-full pl-10 pr-9 py-2.5 border border-zinc-300 text-sm bg-white focus:border-[#111111] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-[#111111]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category & Filter Bar */}
      <div className="py-5 border-b border-zinc-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category filter">
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setPage(1);
            }}
            className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              category === 'all'
                ? 'bg-[#111111] text-white'
                : 'bg-[#F4F4F5] text-zinc-700 hover:text-[#111111]'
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
              className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                category === cat.slug
                  ? 'bg-[#111111] text-white'
                  : 'bg-[#F4F4F5] text-zinc-700 hover:text-[#111111]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setOnlyNew((prev) => !prev);
              setPage(1);
            }}
            className={`px-3 py-2 text-xs border whitespace-nowrap ${
              onlyNew
                ? 'border-[#111111] bg-[#111111] text-white'
                : 'border-zinc-300 text-zinc-700 hover:border-[#111111]'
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
            className={`px-3 py-2 text-xs border whitespace-nowrap ${
              onlySale
                ? 'border-[#111111] bg-[#111111] text-white'
                : 'border-zinc-300 text-zinc-700 hover:border-[#111111]'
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
      <div className="py-4 flex items-center justify-between text-xs text-zinc-500">
        <span className="tabular-nums">
          {pagination.totalItems} piece{pagination.totalItems === 1 ? '' : 's'} shown
        </span>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-[#111111] underline underline-offset-4"
          >
            Clear all filters
          </button>
        )}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="animate-pulse">
              <div className="aspect-[3/4] bg-zinc-100" />
              <div className="mt-4 h-3 w-20 bg-zinc-100" />
              <div className="mt-2 h-4 w-44 bg-zinc-100" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="my-16 py-16 border border-zinc-200 bg-[#F7F7F7] text-center px-6">
          <h2 className="font-display text-3xl text-[#111111]">
            No pieces match your current selection
          </h2>
          <p className="mt-2 text-sm text-zinc-500">
            Adjust your search terms or reset filters to explore the full collection.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-6 px-6 py-2.5 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <nav
          className="mt-14 pt-8 border-t border-zinc-200 flex items-center justify-between"
          aria-label="Catalogue pagination"
        >
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 border border-zinc-300 text-xs font-medium disabled:opacity-40 hover:border-[#111111]"
          >
            Previous
          </button>
          <span className="text-xs text-zinc-600 tabular-nums">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            className="px-4 py-2 border border-zinc-300 text-xs font-medium disabled:opacity-40 hover:border-[#111111]"
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}
