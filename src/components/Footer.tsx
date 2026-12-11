import { useStore } from '../context/StoreContext';

export function Footer() {
  const { navigate } = useStore();

  return (
    <footer className="bg-[#141311] text-[#FAF9F7] mt-24">
      <div className="max-w-[1320px] mx-auto px-6 sm:px-8 py-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
        <div>
          <span className="font-display text-xl tracking-[0.26em] font-semibold text-[#FAF9F7]">
            NOVA
          </span>
          <p className="mt-4 text-sm text-[#A59F96] leading-relaxed max-w-xs">
            Architectural tailoring, Italian calfskin footwear, and enduring wardrobe essentials crafted with quiet restraint.
          </p>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#FAF9F7]/90">
            Catalogue
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-[#A59F96]">
            <li>
              <a
                href="/shop?category=clothing"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop?category=clothing');
                }}
                className="hover:text-[#FAF9F7] transition-colors"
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
                className="hover:text-[#FAF9F7] transition-colors"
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
                className="hover:text-[#FAF9F7] transition-colors"
              >
                Bags
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#FAF9F7]/90">
            Client Care
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-[#A59F96]">
            <li>
              <a
                href="/account"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/account');
                }}
                className="hover:text-[#FAF9F7] transition-colors"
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
                className="hover:text-[#FAF9F7] transition-colors"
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
                className="hover:text-[#FAF9F7] transition-colors"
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
                className="hover:text-[#FAF9F7] transition-colors"
              >
                Password Recovery
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold tracking-wider uppercase text-[#FAF9F7]/90">
            Environment &amp; Delivery
          </h3>
          <p className="mt-4 text-xs text-[#A59F96] leading-relaxed">
            Checkout operates in TEST-MODE simulation. No real card numbers are collected or processed.
          </p>
          <p className="mt-2.5 text-xs text-[#A59F96] leading-relaxed">
            Complimentary standard courier shipping on orders over $350.00.
          </p>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#A59F96]">
          <span>© {new Date().getFullYear()} NOVA Fashion Retail. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a
              href="/shop?sale=1"
              onClick={(e) => {
                e.preventDefault();
                navigate('/shop?sale=1');
              }}
              className="hover:text-[#FAF9F7] transition-colors"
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
              className="hover:text-[#FAF9F7] transition-colors"
            >
              Client &amp; Staff Access
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
