import { Menu, ShoppingBag, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStore } from '../context/StoreContext';

export function Navbar() {
  const { route, navigate, user, cart, setBagOpen } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const isStaffOrAdmin = user?.role === 'staff' || user?.role === 'admin';
  const currentPath = route.split('?')[0];

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const navLinks = [
    { label: 'Shop', path: '/shop' },
    { label: 'Collections', path: '/shop?featured=1' },
    { label: 'Wishlist', path: '/wishlist' },
    {
      label: user ? 'Account' : 'Sign In',
      path: user ? '/account' : '/login',
    },
    ...(isStaffOrAdmin ? [{ label: 'Admin', path: '/admin' }] : []),
  ];

  const handleNav = (path: string) => {
    setMobileOpen(false);
    navigate(path);
  };

  return (
    <header
      className={`sticky top-0 z-50 w-full transition-all duration-300 ${
        scrolled
          ? 'nova-header-glass border-b border-black/[0.07] shadow-[0_4px_24px_rgba(20,19,17,0.04)]'
          : 'bg-[#FAF9F7]/95 border-b border-[#E5E0D8]'
      }`}
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-8 text-[13px]">
        {/* Zone 1: Minimal Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleNav('/');
          }}
          className="font-display text-lg font-semibold tracking-[0.28em] text-[#141311] whitespace-nowrap shrink-0 hover:opacity-75 transition-opacity"
        >
          NOVA
        </a>

        {/* Zone 2: Clean Typography Navigation */}
        <nav
          className="hidden md:flex items-center gap-8 font-normal text-[#6E6961]"
          aria-label="Primary Navigation"
        >
          {navLinks.map((link) => {
            const active =
              (link.path === '/shop' &&
                currentPath === '/shop' &&
                route !== '/shop?featured=1') ||
              (link.path === '/shop?featured=1' && route === '/shop?featured=1') ||
              (link.path !== '/shop' &&
                link.path !== '/shop?featured=1' &&
                link.path === currentPath);
            return (
              <a
                key={link.label}
                href={link.path}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(link.path);
                }}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors hover:text-[#141311] ${
                  active ? 'text-[#141311] font-medium' : 'text-[#6E6961]'
                }`}
              >
                <span>{link.label}</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-0.5 h-[1.5px] bg-[#141311] rounded-full transition-transform duration-200 origin-center ${
                    active ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Bag Trigger & Mobile Menu Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setBagOpen(true)}
            aria-label={`Open shopping bag (${cart.itemCount} items)`}
            className="px-4 py-2 rounded-full bg-[#141311] text-[#FAF9F7] hover:bg-[#2A2824] text-xs font-medium tracking-wide flex items-center gap-2 cursor-pointer transition-all duration-200 whitespace-nowrap tabular-nums shadow-xs"
          >
            <ShoppingBag className="w-3.5 h-3.5 stroke-[1.75]" />
            <span>Bag ({cart.itemCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 rounded-full text-[#141311] hover:bg-[#EFECE6] cursor-pointer transition-colors"
          >
            {mobileOpen ? (
              <X className="w-5 h-5 stroke-[1.75]" />
            ) : (
              <Menu className="w-5 h-5 stroke-[1.75]" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          className="md:hidden bg-[#FAF9F7] border-t border-[#E5E0D8] px-6 py-4 flex flex-col gap-1 shadow-lg"
          aria-label="Mobile Navigation"
        >
          {navLinks.map((link) => {
            const active = link.path === currentPath;
            return (
              <a
                key={link.label}
                href={link.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(link.path);
                }}
                className={`py-2.5 px-3 rounded-xl text-sm flex items-center justify-between transition-colors ${
                  active
                    ? 'bg-[#EFECE6] text-[#141311] font-medium'
                    : 'text-[#6E6961] hover:text-[#141311]'
                }`}
              >
                <span>{link.label}</span>
              </a>
            );
          })}
        </nav>
      )}
    </header>
  );
}
