import { useStore } from '../context/StoreContext';

export function Footer() {
  const { navigate } = useStore();

  return (
    <footer className="border-t border-zinc-200 bg-white mt-24">
      <div className="max-w-[1320px] mx-auto px-6 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
        <div>
          <span className="font-display text-xl tracking-[0.22em] font-semibold text-[#111111]">
            NOVA
          </span>
          <p className="mt-3 text-sm text-zinc-500 leading-relaxed max-w-xs">
            Architectural tailoring, Italian calfskin footwear, and enduring wardrobe essentials.
          </p>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#111111]">
            Catalogue
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-zinc-600">
            <li>
              <a
                href="/shop?category=clothing"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop?category=clothing');
                }}
                className="hover:text-[#111111]"
              >
                Clothing
              </a>
            </li>
            <li>
              <a
                href="/shop?category=shoes"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop?category=shoes');
                }}
                className="hover:text-[#111111]"
              >
                Shoes
              </a>
            </li>
            <li>
              <a
                href="/shop?category=bags"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop?category=bags');
                }}
                className="hover:text-[#111111]"
              >
                Bags
              </a>
            </li>
            <li>
              <a
                href="/shop?category=accessories"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop?category=accessories');
                }}
                className="hover:text-[#111111]"
              >
                Accessories
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#111111]">
            Client Care
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-zinc-600">
            <li>
              <a
                href="/account"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/account');
                }}
                className="hover:text-[#111111]"
              >
                Order History
              </a>
            </li>
            <li>
              <a
                href="/wishlist"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/wishlist');
                }}
                className="hover:text-[#111111]"
              >
                Saved Wishlist
              </a>
            </li>
            <li>
              <a
                href="/cart"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/cart');
                }}
                className="hover:text-[#111111]"
              >
                Shopping Bag
              </a>
            </li>
            <li>
              <a
                href="/forgot-password"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/forgot-password');
                }}
                className="hover:text-[#111111]"
              >
                Password Recovery
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#111111]">
            Environment & Payments
          </h3>
          <p className="mt-4 text-xs text-zinc-500 leading-relaxed">
            Checkout operates in TEST-MODE simulation. No real card numbers are collected or processed.
          </p>
          <p className="mt-2 text-xs text-zinc-500 leading-relaxed">
            Complimentary standard shipping on orders over $350.00.
          </p>
        </div>
      </div>

      <div className="border-t border-zinc-200/80">
        <div className="max-w-[1320px] mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <span>© {new Date().getFullYear()} NOVA Fashion Retail. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a
              href="/shop?sale=1"
              onClick={(e) => {
                e.preventDefault();
                navigate('/shop?sale=1');
              }}
              className="hover:text-[#111111]"
            >
              Seasonal Archive
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                navigate('/login');
              }}
              className="hover:text-[#111111]"
            >
              Client & Staff Access
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
