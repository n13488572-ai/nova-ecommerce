import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, setCsrfToken, setUnauthorizedHandler } from '../api';
import type { CartPayload, Category, Collection, User, WishlistItem } from '../types';

export interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'error';
  text: string;
}

interface StoreContextValue {
  route: string;
  navigate: (to: string) => void;
  user: User | null;
  authLoaded: boolean;
  cart: CartPayload;
  wishlist: WishlistItem[];
  categories: Category[];
  collections: Collection[];
  bagOpen: boolean;
  setBagOpen: (open: boolean) => void;
  toasts: ToastMessage[];
  notify: (text: string, type?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: number) => void;
  refreshAuth: () => Promise<void>;
  refreshCart: () => Promise<void>;
  refreshWishlist: () => Promise<void>;
  refreshTaxonomy: () => Promise<void>;
  addToCart: (variantId: number, quantity?: number) => Promise<boolean>;
  updateCartItem: (itemId: number, quantity: number) => Promise<void>;
  removeCartItem: (itemId: number) => Promise<void>;
  toggleWishlist: (productId: number) => Promise<void>;
  isInWishlist: (productId: number) => boolean;
  logout: () => Promise<void>;
  setSessionUser: (user: User | null, csrfToken: string | null) => void;
}

const emptyCart: CartPayload = {
  items: [],
  itemCount: 0,
  totals: {
    subtotalCents: 0,
    discountCents: 0,
    shippingCents: 0,
    taxCents: 0,
    totalCents: 0,
    freeShippingApplied: false,
  },
  coupon: null,
};

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<string>(
    () => window.location.pathname + window.location.search,
  );
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const [authLoaded, setAuthLoaded] = useState(false);
  const [cart, setCart] = useState<CartPayload>(emptyCart);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, type: 'info' | 'success' | 'error' = 'info') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  const navigate = useCallback((to: string) => {
    let target = to;
    if (to.startsWith('http://') || to.startsWith('https://')) {
      try {
        const u = new URL(to);
        target = u.pathname + u.search;
      } catch {
        target = to;
      }
    }
    if (target !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', target);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (userRef.current) {
        setUser(null);
        setCsrfToken(null);
        setWishlist([]);
        notify('Your session expired. Please sign in again.', 'info');
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [notify]);

  const refreshCart = useCallback(async () => {
    try {
      const data = await apiRequest<CartPayload>('/api/cart');
      setCart(data);
    } catch {
      // Keep existing cart on transient failure
    }
  }, []);

  const refreshWishlist = useCallback(async () => {
    try {
      const data = await apiRequest<{ items: WishlistItem[] }>('/api/wishlist');
      setWishlist(data.items);
    } catch {
      setWishlist([]);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: User | null; csrfToken: string | null }>(
        '/api/auth/me',
      );
      setUser(data.user);
      setCsrfToken(data.csrfToken);
      if (data.user) {
        await refreshWishlist();
      } else {
        setWishlist([]);
      }
    } catch {
      setUser(null);
      setCsrfToken(null);
      setWishlist([]);
    } finally {
      setAuthLoaded(true);
    }
  }, [refreshWishlist]);

  const refreshTaxonomy = useCallback(async () => {
    try {
      const [catRes, colRes] = await Promise.all([
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ collections: Collection[] }>('/api/collections'),
      ]);
      setCategories(catRes.categories.filter((c) => c.slug !== 'accessories'));
      setCollections(colRes.collections);
    } catch {
      // Ignore initial load error
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    void refreshCart();
    void refreshTaxonomy();
  }, [refreshAuth, refreshCart, refreshTaxonomy]);

  const setSessionUser = useCallback(
    (nextUser: User | null, csrfToken: string | null) => {
      setUser(nextUser);
      setCsrfToken(csrfToken);
      void refreshCart();
      if (nextUser) {
        void refreshWishlist();
      } else {
        setWishlist([]);
      }
    },
    [refreshCart, refreshWishlist],
  );

  const addToCart = useCallback(
    async (variantId: number, quantity: number = 1) => {
      try {
        const updated = await apiRequest<CartPayload>('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ variantId, quantity }),
        });
        setCart(updated);
        setBagOpen(true);
        notify('Added to your shopping bag.', 'success');
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Could not add item to bag.';
        notify(msg, 'error');
        return false;
      }
    },
    [notify],
  );

  const updateCartItem = useCallback(
    async (itemId: number, quantity: number) => {
      try {
        const updated = await apiRequest<CartPayload>(`/api/cart/items/${itemId}`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity }),
        });
        setCart(updated);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Unable to update quantity.';
        notify(msg, 'error');
      }
    },
    [notify],
  );

  const removeCartItem = useCallback(
    async (itemId: number) => {
      try {
        const updated = await apiRequest<CartPayload>(`/api/cart/items/${itemId}`, {
          method: 'DELETE',
        });
        setCart(updated);
        notify('Item removed from bag.', 'info');
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Unable to remove item.';
        notify(msg, 'error');
      }
    },
    [notify],
  );

  const isInWishlist = useCallback(
    (productId: number) => wishlist.some((w) => w.product_id === productId),
    [wishlist],
  );

  const toggleWishlist = useCallback(
    async (productId: number) => {
      if (!user) {
        notify('Sign in to save pieces to your wishlist.', 'info');
        navigate('/login');
        return;
      }
      const exists = wishlist.some((w) => w.product_id === productId);
      try {
        if (exists) {
          await apiRequest(`/api/wishlist/${productId}`, { method: 'DELETE' });
          notify('Removed from wishlist.', 'info');
        } else {
          await apiRequest(`/api/wishlist/${productId}`, { method: 'POST' });
          notify('Saved to your wishlist.', 'success');
        }
        await refreshWishlist();
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Could not update wishlist.';
        notify(msg, 'error');
      }
    },
    [user, wishlist, notify, navigate, refreshWishlist],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setCsrfToken(null);
      setWishlist([]);
      await refreshCart();
      notify('You have signed out.', 'info');
      navigate('/');
    }
  }, [navigate, notify, refreshCart]);

  return (
    <StoreContext.Provider
      value={{
        route,
        navigate,
        user,
        authLoaded,
        cart,
        wishlist,
        categories,
        collections,
        bagOpen,
        setBagOpen,
        toasts,
        notify,
        dismissToast,
        refreshAuth,
        refreshCart,
        refreshWishlist,
        refreshTaxonomy,
        addToCart,
        updateCartItem,
        removeCartItem,
        toggleWishlist,
        isInWishlist,
        logout,
        setSessionUser,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
