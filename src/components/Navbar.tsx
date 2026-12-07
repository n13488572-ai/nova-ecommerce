import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../context/StoreContext';

export function Navbar() {
  const { route, navigate, user, cart, wishlist, setBagOpen } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isStaffOrAdmin = user?.role === 'staff' || user?.role === 'admin';
  const currentPath = route.split('?')[0];

  const navLinks = [
    { label: 'Shop', path: '/shop' },
    { label: 'Collections', path: '/shop?featured=1' },
    { label: 'Wishlist', path: '/wishlist', suffix: wishlist.length > 0 ? ` (${wishlist.length})` : '' },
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
    <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-zinc-200/80">
      <div className="max-w-[1320px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleNav('/');
          }}
          className="font-display text-2xl font-semibold tracking-[0.22em] text-[#111111] whitespace-nowrap shrink-0"
        >
          NOVA
        </a>

        {/* Zone 2: 4-5 Single-Line Navigation Links */}
        <nav
          className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600"
          aria-label="Primary Navigation"
        >
          {navLinks.map((link) => {
            const active =
              link.path === currentPath ||
              (link.path === '/shop?featured=1' && route === '/shop?featured=1');
            return (
              <a
                key={link.label}
                href={link.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(link.path);
                }}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] underline-offset-8 ${
                  active ? 'text-[#111111] underline' : ''
                }`}
              >
                {link.label}
                {link.suffix ?? ''}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action (Bag) + Mobile Menu Trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setBagOpen(true)}
            aria-label={`Open shopping bag (${cart.itemCount} items)`}
            className="px-4 py-2 bg-[#111111] text-white text-xs font-medium tracking-wide hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 tabular-nums"
          >
            Bag ({cart.itemCount})
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 text-[#111111]"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          className="md:hidden bg-white border-t border-zinc-200 px-6 py-4 flex flex-col gap-3"
          aria-label="Mobile Navigation"
        >
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.path}
              onClick={(e) => {
                e.preventDefault();
                handleNav(link.path);
              }}
              className="py-2 text-sm font-medium text-[#111111] border-b border-zinc-100 last:border-b-0"
            >
              {link.label}
              {link.suffix ?? ''}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
