import { Button } from '../components/ui';
import { useStore } from '../context/StoreContext';

export function NotFoundPage() {
  const { navigate } = useStore();

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 py-28 text-center">
      <p className="text-xs tracking-[0.2em] uppercase text-[#6E6961]">404</p>
      <h1 className="mt-2 font-display text-5xl font-medium text-[#141311]">
        Page Not Found
      </h1>
      <p className="mt-3 text-sm text-[#6E6961] max-w-md mx-auto leading-relaxed">
        The requested route does not exist in this catalogue. Return to the storefront or explore our latest pieces.
      </p>
      <div className="mt-8 flex items-center justify-center gap-3.5">
        <Button variant="primary" size="lg" onClick={() => navigate('/')}>
          Homepage
        </Button>
        <Button variant="secondary" size="lg" onClick={() => navigate('/shop')}>
          Browse Catalogue
        </Button>
      </div>
    </main>
  );
}
