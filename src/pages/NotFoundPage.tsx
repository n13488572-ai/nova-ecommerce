import { useStore } from '../context/StoreContext';

export function NotFoundPage() {
  const { navigate } = useStore();

  return (
    <main className="max-w-[1320px] mx-auto px-6 py-28 text-center">
      <p className="text-xs tracking-widest uppercase text-zinc-500">404</p>
      <h1 className="mt-2 font-display text-5xl font-medium text-[#111111]">
        Page Not Found
      </h1>
      <p className="mt-3 text-sm text-zinc-500 max-w-md mx-auto">
        The requested route does not exist in this catalogue. Return to the storefront or explore our latest pieces.
      </p>
      <div className="mt-8 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-6 py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800"
        >
          Homepage
        </button>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-6 py-3 border border-[#111111] text-[#111111] text-sm font-medium hover:bg-zinc-50"
        >
          Browse Catalogue
        </button>
      </div>
    </main>
  );
}
