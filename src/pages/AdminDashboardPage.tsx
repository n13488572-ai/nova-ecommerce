import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { NovaSelect } from '../components/NovaSelect';
import {
  Alert,
  Button,
  ConfirmModal,
  EmptyState,
  PanelSkeleton,
  PasswordField,
} from '../components/ui';
import { useStore } from '../context/StoreContext';
import { type Order, type Product, type Review, formatPrice } from '../types';
import { validatePasswordForRegistration } from '../utils/validation';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'catalog'
  | 'taxonomy'
  | 'coupons'
  | 'reviews'
  | 'users'
  | 'reports';

interface AdminOverviewData {
  liveStats: { order_count: number; revenue_cents: number; avg_order_cents: number };
  sampleStats: { order_count: number; revenue_cents: number };
  counts: {
    active_products: number;
    active_variants: number;
    total_units: number;
    low_stock_variants: number;
    customer_count: number;
    open_orders: number;
  };
  lowStock: Array<{
    id: number;
    sku: string;
    size: string;
    color_name: string;
    stock_quantity: number;
    low_stock_threshold: number;
    product_name: string;
  }>;
  recentOrders: Order[];
}

interface SalesByCategoryRow {
  category_name: string;
  live_revenue_cents: number;
  sample_revenue_cents: number;
  units_sold: number;
}

function CategoryRevenueChart({ rows }: { rows: SalesByCategoryRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="text-xs text-[#6E6961]">
        No category revenue recorded yet.
      </p>
    );
  }
  const totals = rows.map((r) => r.live_revenue_cents + r.sample_revenue_cents);
  const maxCents = Math.max(1, ...totals);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-[11px] text-[#6E6961]">
        <span>Category Revenue Breakdown (Live + Sample Seed)</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#141311] inline-block" />
            Live
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C7C0B4] inline-block" />
            Sample Seed
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 640 ${rows.length * 42 + 12}`}
        role="img"
        aria-label="Category Revenue Bar Chart"
        className="w-full h-auto"
      >
        {rows.map((row, idx) => {
          const y = idx * 42 + 8;
          const barMaxWidth = 340;
          const liveW = Math.round((row.live_revenue_cents / maxCents) * barMaxWidth);
          const sampleW = Math.round((row.sample_revenue_cents / maxCents) * barMaxWidth);
          const combined = row.live_revenue_cents + row.sample_revenue_cents;
          return (
            <g key={row.category_name} transform={`translate(0, ${y})`}>
              <text
                x="0"
                y="16"
                className="fill-[#141311]"
                fontSize="11"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {row.category_name}
              </text>
              <rect
                x="130"
                y="4"
                width={barMaxWidth}
                height="16"
                rx="4" fill="#EFECE6"
              />
              {liveW > 0 && (
                <rect x="130" y="4" width={liveW} height="16" rx="4" fill="#141311" />
              )}
              {sampleW > 0 && (
                <rect
                  x={130 + liveW}
                  y="4"
                  width={sampleW}
                  height="16"
                  rx="4" fill="#C7C0B4"
                />
              )}
              <text
                x="636"
                y="16"
                textAnchor="end"
                className="fill-[#141311]"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatPrice(combined)} ({row.units_sold}u)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function AdminDashboardPage() {
  const { user, authLoaded, navigate, categories, collections, refreshTaxonomy, notify } =
    useStore();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [coupons, setCoupons] = useState<
    Array<{
      id: number;
      code: string;
      description: string;
      discount_type: string;
      discount_value: number;
      min_order_cents: number;
      used_count: number;
      is_active: number;
    }>
  >([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [usersList, setUsersList] = useState<
    Array<{
      id: number;
      email: string;
      full_name: string;
      role: string;
      is_active: number;
      email_verified?: number;
      is_sample_data: number;
      order_count: number;
      lifetime_spend_cents: number;
    }>
  >([]);
  const [salesReport, setSalesReport] = useState<{
    byCategory: SalesByCategoryRow[];
  } | null>(null);
  const [inventoryReport, setInventoryReport] = useState<{
    movements: Array<{
      id: number;
      sku: string;
      product_name: string;
      delta: number;
      reason: string;
      reference_id: string;
      actor_email: string | null;
      created_at: string;
    }>;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      actor_email: string;
      action: string;
      entity_type: string;
      entity_id: string;
      details_json: string;
      created_at: string;
    }>
  >([]);

  // Product Creation Form State
  const [newProdName, setNewProdName] = useState('');
  const [newProdCatId, setNewProdCatId] = useState<number>(1);
  const [newProdPriceDollars, setNewProdPriceDollars] = useState('320');
  const [newProdSaleDollars, setNewProdSaleDollars] = useState('');
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdImage, setNewProdImage] = useState(
    '/src/assets/images/nova_coat_camel_1796642038520.jpg',
  );
  const [newProdSku, setNewProdSku] = useState('');
  const [newProdSize, setNewProdSize] = useState('M');
  const [newProdColor, setNewProdColor] = useState('Black');
  const [newProdStock, setNewProdStock] = useState('12');
  const [uploadingCreateImg, setUploadingCreateImg] = useState(false);

  // Stock editor map & inline product edit / add-variant / image-manager drawers
  const [stockDrafts, setStockDrafts] = useState<Record<number, string>>({});
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
  const [editBaseDollars, setEditBaseDollars] = useState('');
  const [editSaleDollars, setEditSaleDollars] = useState('');
  const [editFeatured, setEditFeatured] = useState(false);
  const [addingVarProdId, setAddingVarProdId] = useState<number | null>(null);
  const [addVarSku, setAddVarSku] = useState('');
  const [addVarSize, setAddVarSize] = useState('M');
  const [addVarColor, setAddVarColor] = useState('Black');
  const [addVarHex, setAddVarHex] = useState('#111111');
  const [addVarStock, setAddVarStock] = useState('8');

  // Product Image Manager state
  const [managingImagesProdId, setManagingImagesProdId] = useState<number | null>(null);
  const [imgDraftUrl, setImgDraftUrl] = useState('');
  const [imgDraftAlt, setImgDraftAlt] = useState('');
  const [imgDraftColor, setImgDraftColor] = useState('');
  const [imgDraftPrimary, setImgDraftPrimary] = useState(false);
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  // Confirm modals
  const [deleteProdTarget, setDeleteProdTarget] = useState<Product | null>(null);
  const [deletingProd, setDeletingProd] = useState(false);
  const [deleteImageTarget, setDeleteImageTarget] = useState<number | null>(null);
  const [deletingImage, setDeletingImage] = useState(false);

  // Category / Collection / Coupon / Staff creation
  const [catName, setCatName] = useState('');
  const [colName, setColName] = useState('');
  const [colSeason, setColSeason] = useState('AW26');
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'fixed'>('percent');
  const [couponValue, setCouponValue] = useState('15');
  const [couponMinDollars, setCouponMinDollars] = useState('100');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'staff' | 'admin'>('staff');
  const [staffError, setStaffError] = useState('');

  const isAllowed = user?.role === 'admin' || user?.role === 'staff';
  const isAdmin = user?.role === 'admin';

  const loadTab = useCallback(
    async (target: AdminTab) => {
      try {
        if (target === 'overview') {
          const [ovRes, salesRes] = await Promise.all([
            apiRequest<AdminOverviewData>('/api/admin/overview'),
            apiRequest<typeof salesReport>('/api/admin/reports/sales'),
          ]);
          setOverview(ovRes);
          setSalesReport(salesRes);
        } else if (target === 'orders') {
          const res = await apiRequest<{ orders: Order[] }>('/api/admin/orders');
          setOrders(res.orders);
        } else if (target === 'catalog') {
          const res = await apiRequest<{ products: Product[] }>(
            '/api/admin/products',
          );
          setProducts(res.products);
        } else if (target === 'coupons') {
          const res = await apiRequest<{ coupons: typeof coupons }>(
            '/api/admin/coupons',
          );
          setCoupons(res.coupons);
        } else if (target === 'reviews') {
          const res = await apiRequest<{ reviews: Review[] }>(
            '/api/admin/reviews',
          );
          setReviews(res.reviews);
        } else if (target === 'users') {
          const res = await apiRequest<{ users: typeof usersList }>(
            '/api/admin/customers',
          );
          setUsersList(res.users);
        } else if (target === 'reports') {
          const [sales, inv] = await Promise.all([
            apiRequest<typeof salesReport>('/api/admin/reports/sales'),
            apiRequest<typeof inventoryReport>('/api/admin/reports/inventory'),
          ]);
          setSalesReport(sales);
          setInventoryReport(inv);
          if (isAdmin) {
            const logs = await apiRequest<{ logs: typeof auditLogs }>(
              '/api/admin/audit-logs',
            );
            setAuditLogs(logs.logs);
          } else {
            setAuditLogs([]);
          }
        }
      } catch (err) {
        notify(
          err instanceof ApiError ? err.message : 'Unable to load admin data.',
          'error',
        );
      }
    },
    [isAdmin, notify],
  );

  useEffect(() => {
    if (authLoaded && !isAllowed) return;
    if (isAllowed) {
      void loadTab(tab);
    }
  }, [authLoaded, isAllowed, tab, loadTab]);

  useEffect(() => {
    if (categories.length > 0) {
      setNewProdCatId(categories[0].id);
    }
  }, [categories]);

  const filteredOrders = useMemo(() => {
    if (orderStatusFilter === 'all') return orders;
    return orders.filter((o) => o.status === orderStatusFilter);
  }, [orders, orderStatusFilter]);

  const filteredProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q) ||
        (p.variants || []).some((v) => v.sku.toLowerCase().includes(q)),
    );
  }, [products, catalogSearch]);

  if (!authLoaded) {
    return (
      <main className="max-w-[1320px] mx-auto px-6 py-16">
        <PanelSkeleton rows={6} />
      </main>
    );
  }

  if (!isAllowed) {
    return (
      <main className="max-w-[1320px] mx-auto px-6 py-24">
        <EmptyState
          title="Administrator Authorization Required"
          description="This operations console is protected by server-side role permissions."
          actionLabel={user ? 'Return to Account' : 'Sign In'}
          onAction={() => navigate(user ? '/account' : '/login?next=/admin')}
        />
      </main>
    );
  }

  const handleOrderStatusChange = async (orderId: number, status: string) => {
    try {
      await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Order updated to ${status}.`, 'success');
      void loadTab('orders');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Update failed.', 'error');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const baseCents = Math.round(Number(newProdPriceDollars) * 100);
      const saleCents = newProdSaleDollars.trim()
        ? Math.round(Number(newProdSaleDollars) * 100)
        : null;
      await apiRequest('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          name: newProdName,
          categoryId: newProdCatId,
          description: newProdDesc,
          basePriceCents: baseCents,
          salePriceCents: saleCents,
          isFeatured: true,
          isNewArrival: true,
          imageUrl: newProdImage,
          initialSku: newProdSku || undefined,
          initialSize: newProdSize,
          initialColor: newProdColor,
          initialStock: Number(newProdStock),
        }),
      });
      setNewProdName('');
      setNewProdDesc('');
      setNewProdSku('');
      notify('Product created.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to create product.',
        'error',
      );
    }
  };

  const handleUpdateStock = async (variantId: number, currentStock: number) => {
    const raw = stockDrafts[variantId];
    const nextQty = raw !== undefined ? Number(raw) : currentStock;
    try {
      await apiRequest(`/api/admin/variants/${variantId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stockQuantity: nextQty,
          reason: 'admin_console_adjustment',
        }),
      });
      notify('Variant inventory updated and logged.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Failed to update stock.',
        'error',
      );
    }
  };

  const confirmDeleteProduct = async () => {
    if (!deleteProdTarget) return;
    setDeletingProd(true);
    try {
      await apiRequest(`/api/admin/products/${deleteProdTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteProdTarget(null);
      notify('Product deleted.', 'info');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to delete product.',
        'error',
      );
    } finally {
      setDeletingProd(false);
    }
  };

  const handleSaveProductEdit = async (e: React.FormEvent, productId: number) => {
    e.preventDefault();
    try {
      const basePriceCents = Math.round(Number(editBaseDollars) * 100);
      const salePriceCents = editSaleDollars.trim()
        ? Math.round(Number(editSaleDollars) * 100)
        : null;
      await apiRequest(`/api/admin/products/${productId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          basePriceCents,
          salePriceCents,
          isFeatured: editFeatured,
        }),
      });
      setEditingProdId(null);
      notify('Product pricing & status updated.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to update product.',
        'error',
      );
    }
  };

  const handleAddVariant = async (e: React.FormEvent, productId: number) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/products/${productId}/variants`, {
        method: 'POST',
        body: JSON.stringify({
          sku: addVarSku,
          size: addVarSize,
          colorName: addVarColor,
          colorHex: addVarHex,
          stockQuantity: Number(addVarStock),
        }),
      });
      setAddingVarProdId(null);
      setAddVarSku('');
      notify('Variant added to product.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to add variant.',
        'error',
      );
    }
  };

  const uploadValidatedRasterFile = async (file: File): Promise<string | null> => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimes.includes(file.type.toLowerCase())) {
      notify('Only JPEG, PNG, and WebP images are permitted.', 'error');
      return null;
    }
    if (file.size <= 0 || file.size > 2 * 1024 * 1024) {
      notify('Uploaded image must be 2 MB or smaller.', 'error');
      return null;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Unable to read image file.'));
      reader.readAsDataURL(file);
    });
    const uploaded = await apiRequest<{ imageUrl: string }>('/api/admin/uploads/image', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type,
        dataBase64: dataUrl,
      }),
    });
    return uploaded.imageUrl;
  };

  const handleCreateProductFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCreateImg(true);
    try {
      const url = await uploadValidatedRasterFile(file);
      if (url) {
        setNewProdImage(url);
        notify('Image validated and attached.', 'success');
      }
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to upload image.',
        'error',
      );
    } finally {
      setUploadingCreateImg(false);
    }
  };

  const handleProductImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingProdImg(true);
    try {
      const url = await uploadValidatedRasterFile(file);
      if (url) {
        setImgDraftUrl(url);
        notify('Image validated. Click "Add Image" to attach to product.', 'success');
      }
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to upload image.',
        'error',
      );
    } finally {
      setUploadingProdImg(false);
    }
  };

  const handleAddProductImage = async (e: React.FormEvent, productId: number) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/products/${productId}/images`, {
        method: 'POST',
        body: JSON.stringify({
          imageUrl: imgDraftUrl.trim(),
          altText: imgDraftAlt.trim(),
          colorName: imgDraftColor.trim() || null,
          isPrimary: imgDraftPrimary,
        }),
      });
      setImgDraftUrl('');
      setImgDraftAlt('');
      setImgDraftColor('');
      setImgDraftPrimary(false);
      notify('Product image added.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to add product image.',
        'error',
      );
    }
  };

  const handleSetPrimaryImage = async (imageId: number) => {
    try {
      await apiRequest(`/api/admin/images/${imageId}/primary`, {
        method: 'PATCH',
      });
      notify('Primary product image updated.', 'success');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to update primary image.',
        'error',
      );
    }
  };

  const confirmDeleteProductImage = async () => {
    if (deleteImageTarget === null) return;
    setDeletingImage(true);
    try {
      await apiRequest(`/api/admin/images/${deleteImageTarget}`, {
        method: 'DELETE',
      });
      setDeleteImageTarget(null);
      notify('Image removed.', 'info');
      void loadTab('catalog');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to remove image.',
        'error',
      );
    } finally {
      setDeletingImage(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name: catName }),
      });
      setCatName('');
      await refreshTaxonomy();
      notify('Category created.', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed.', 'error');
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/collections', {
        method: 'POST',
        body: JSON.stringify({ name: colName, season: colSeason }),
      });
      setColName('');
      await refreshTaxonomy();
      notify('Collection created.', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed.', 'error');
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const value =
        couponType === 'fixed'
          ? Math.round(Number(couponValue) * 100)
          : Number(couponValue);
      await apiRequest('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: couponCode,
          discountType: couponType,
          discountValue: value,
          minOrderCents: Math.round(Number(couponMinDollars) * 100),
        }),
      });
      setCouponCode('');
      notify('Coupon created.', 'success');
      void loadTab('coupons');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed.', 'error');
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    const pwErr = validatePasswordForRegistration(staffPassword);
    if (pwErr) {
      setStaffError(pwErr);
      return;
    }
    try {
      await apiRequest('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: staffName,
          email: staffEmail,
          password: staffPassword,
          role: staffRole,
        }),
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      notify('Staff account provisioned.', 'success');
      void loadTab('users');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed.';
      setStaffError(msg);
      notify(msg, 'error');
    }
  };

  const handleRoleChange = async (
    targetUserId: number,
    nextRole: 'customer' | 'staff' | 'admin',
  ) => {
    try {
      await apiRequest(`/api/admin/users/${targetUserId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      notify(`Account role updated to ${nextRole}.`, 'success');
      void loadTab('users');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to update role.', 'error');
    }
  };

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'orders', label: 'Orders' },
    { id: 'catalog', label: 'Products & Inventory' },
    { id: 'taxonomy', label: 'Categories & Collections' },
    { id: 'coupons', label: 'Coupons' },
    { id: 'reviews', label: 'Reviews' },
    { id: 'users', label: 'Customers & Staff' },
    { id: 'reports', label: isAdmin ? 'Reports & Audit Logs' : 'Reports' },
  ];

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-20">
      <div className="pb-6 border-b border-[#E5E0D8] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest uppercase text-[#6E6961]">
            Operations Console · Signed in as {user?.email} ({user?.role})
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-medium text-[#141311]">
            NOVA Administration
          </h1>
        </div>
      </div>

      {/* Mobile Tabs */}
      <div className="lg:hidden py-4 border-b border-[#E5E0D8] flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === t.id
                ? 'bg-[#141311] text-[#FAF9F7]'
                : 'bg-[#EFECE6] text-[#5C574F] hover:text-[#141311]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-8 flex flex-col lg:flex-row gap-10 items-start">
        {/* Desktop 240px Left Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 rounded-3xl border border-[#E5E0D8] bg-[#F2EFEA]/70 overflow-hidden sticky top-24">
          <div className="px-5 py-3.5 border-b border-[#E5E0D8] text-[11px] uppercase tracking-widest text-[#6E6961]">
            Operations
          </div>
          <nav aria-label="Admin sections" className="p-2.5 space-y-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#141311] text-[#FAF9F7]'
                    : 'text-[#5C574F] hover:bg-white hover:text-[#141311]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </aside>

        <div className="flex-1 min-w-0 w-full">
          {/* 1. OVERVIEW */}
          {tab === 'overview' && (
            !overview ? (
              <PanelSkeleton rows={6} />
            ) : (
              <section className="space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
                  <div className="rounded-2xl border border-[#E5E0D8] p-5 bg-white">
                    <p className="text-xs text-[#6E6961]">Live Storefront Revenue</p>
                    <p className="mt-2 font-sans text-2xl font-semibold tracking-tight tabular-nums text-[#141311]">
                      {formatPrice(overview.liveStats.revenue_cents)}
                    </p>
                    <p className="mt-1 text-xs text-[#6E6961] tabular-nums">
                      {overview.liveStats.order_count} live order(s)
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E5E0D8] p-5 bg-[#F2EFEA]">
                    <p className="text-xs text-[#6E6961]">Sample Seed Revenue</p>
                    <p className="mt-2 font-sans text-2xl font-semibold tracking-tight tabular-nums text-[#141311]">
                      {formatPrice(overview.sampleStats.revenue_cents)}
                    </p>
                    <p className="mt-1 text-xs text-[#6E6961] tabular-nums">
                      {overview.sampleStats.order_count} seeded demo order(s)
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E5E0D8] p-5 bg-white">
                    <p className="text-xs text-[#6E6961]">Catalog &amp; Inventory</p>
                    <p className="mt-2 font-sans text-2xl font-semibold tracking-tight tabular-nums text-[#141311]">
                      {overview.counts.total_units} units
                    </p>
                    <p className="mt-1 text-xs text-[#6E6961] tabular-nums">
                      {overview.counts.active_products} products ·{' '}
                      {overview.counts.active_variants} variants
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E5E0D8] p-5 bg-white">
                    <p className="text-xs text-[#6E6961]">Attention Needed</p>
                    <p className="mt-2 font-sans text-2xl font-semibold tracking-tight tabular-nums text-[#141311]">
                      {overview.counts.open_orders} open
                    </p>
                    <p className="mt-1 text-xs text-[#6E6961] tabular-nums">
                      {overview.counts.low_stock_variants} low-stock SKU(s)
                    </p>
                  </div>
                </div>

                {salesReport && (
                  <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white">
                    <h2 className="font-display text-2xl text-[#141311] mb-4">
                      Revenue by Category
                    </h2>
                    <CategoryRevenueChart rows={salesReport.byCategory} />
                  </div>
                )}

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                  <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white">
                    <h2 className="font-display text-2xl text-[#141311] mb-4">
                      Low Stock Variants
                    </h2>
                    {overview.lowStock.length === 0 ? (
                      <p className="text-xs text-[#6E6961]">
                        All active SKUs are above threshold.
                      </p>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-[#E5E0D8] text-[#6E6961]">
                          <tr>
                            <th className="py-2">SKU</th>
                            <th className="py-2">Product</th>
                            <th className="py-2">Variant</th>
                            <th className="py-2 text-right">Stock</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F2EFEA]">
                          {overview.lowStock.map((v) => (
                            <tr key={v.id}>
                              <td className="py-2.5 font-mono">{v.sku}</td>
                              <td className="py-2.5">{v.product_name}</td>
                              <td className="py-2.5 text-[#6E6961]">
                                {v.color_name} / {v.size}
                              </td>
                              <td className="py-2.5 text-right tabular-nums font-semibold">
                                {v.stock_quantity}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white">
                    <h2 className="font-display text-2xl text-[#141311] mb-4">
                      Recent Orders
                    </h2>
                    <table className="w-full text-xs text-left">
                      <thead className="border-b border-[#E5E0D8] text-[#6E6961]">
                        <tr>
                          <th className="py-2">Order</th>
                          <th className="py-2">Source</th>
                          <th className="py-2">Status</th>
                          <th className="py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2EFEA]">
                        {overview.recentOrders.map((o) => (
                          <tr key={o.id}>
                            <td className="py-2.5 font-mono">{o.order_number}</td>
                            <td className="py-2.5 text-[#6E6961]">
                              {o.is_sample_data === 1 ? 'Sample Seed' : 'Live'}
                            </td>
                            <td className="py-2.5 uppercase">{o.status}</td>
                            <td className="py-2.5 text-right tabular-nums font-medium">
                              {formatPrice(o.total_cents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )
          )}

          {/* 2. ORDERS */}
          {tab === 'orders' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-xs text-[#6E6961] tabular-nums">
                  {filteredOrders.length} order(s) shown
                </p>
                <NovaSelect
                  aria-label="Filter orders by status"
                  value={orderStatusFilter}
                  onChange={setOrderStatusFilter}
                  align="right"
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'pending', label: 'pending' },
                    { value: 'processing', label: 'processing' },
                    { value: 'shipped', label: 'shipped' },
                    { value: 'delivered', label: 'delivered' },
                    { value: 'cancelled', label: 'cancelled' },
                  ]}
                  className="text-xs min-w-[150px]"
                />
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#E5E0D8] bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F2EFEA] border-b border-[#E5E0D8] text-[#5C574F]">
                    <tr>
                      <th className="px-4 py-3">Order #</th>
                      <th className="px-4 py-3">Client</th>
                      <th className="px-4 py-3">Origin</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Order Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D8]">
                    {filteredOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="px-4 py-3 font-mono font-medium">
                          {o.order_number}
                        </td>
                        <td className="px-4 py-3">
                          <div>{o.customer_name}</div>
                          <div className="text-[#6E6961]">{o.customer_email}</div>
                        </td>
                        <td className="px-4 py-3">
                          {o.is_sample_data === 1 ? 'Sample Seed' : 'Live'}
                        </td>
                        <td className="px-4 py-3 uppercase">{o.payment_status}</td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium">
                          {formatPrice(o.total_cents)}
                        </td>
                        <td className="px-4 py-3">
                          <NovaSelect
                            aria-label={`Order status for ${o.order_number}`}
                            value={o.status}
                            disabled={o.status === 'cancelled' || o.status === 'delivered'}
                            onChange={(val) =>
                              void handleOrderStatusChange(o.id, val)
                            }
                            align="right"
                            options={[
                              { value: 'pending', label: 'pending' },
                              { value: 'processing', label: 'processing' },
                              { value: 'shipped', label: 'shipped' },
                              { value: 'delivered', label: 'delivered' },
                              { value: 'cancelled', label: 'cancelled' },
                            ]}
                            className="text-xs min-w-[122px]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 3. PRODUCTS & INVENTORY */}
          {tab === 'catalog' && (
            <section className="space-y-8">
              <form
                onSubmit={(e) => void handleCreateProduct(e)}
                className="rounded-2xl border border-[#E5E0D8] bg-[#F2EFEA] p-6 space-y-4"
              >
                <h2 className="font-display text-2xl text-[#141311]">
                  Add New Product &amp; Initial Variant
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
                  <input
                    type="text"
                    required
                    placeholder="Product Name"
                    value={newProdName}
                    onChange={(e) => setNewProdName(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                  <NovaSelect
                    aria-label="Product category"
                    value={String(newProdCatId)}
                    onChange={(val) => setNewProdCatId(Number(val))}
                    options={categories.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    }))}
                    className="w-full text-xs"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Price ($ USD)"
                    value={newProdPriceDollars}
                    onChange={(e) => setNewProdPriceDollars(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Sale Price ($ optional)"
                    value={newProdSaleDollars}
                    onChange={(e) => setNewProdSaleDollars(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                  <div className="sm:col-span-2 flex flex-col gap-2">
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        required
                        aria-label="New product image URL"
                        placeholder="https://... or /src/assets/... or upload file"
                        value={newProdImage}
                        onChange={(e) => setNewProdImage(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                      />
                      <label className="px-3.5 py-2 rounded-full border border-[#DED8CE] bg-white text-xs font-medium text-[#141311] hover:border-[#141311] transition-colors cursor-pointer whitespace-nowrap">
                        {uploadingCreateImg ? 'Uploading...' : 'Upload Image'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handleCreateProductFileChange(e)}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    {newProdImage && (
                      <div className="flex items-center gap-2 text-[11px] text-[#6E6961]">
                        <img
                          src={newProdImage}
                          alt="New product preview"
                          referrerPolicy="no-referrer"
                          className="w-8 h-10 rounded-md object-cover border border-[#E5E0D8] bg-white"
                        />
                        <span className="truncate">
                          {newProdImage.startsWith('data:')
                            ? 'Validated raster upload ready for database persistence'
                            : newProdImage}
                        </span>
                      </div>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="Initial SKU (e.g. NVA-NEW-M)"
                    value={newProdSku}
                    onChange={(e) => setNewProdSku(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs font-mono"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Size"
                      value={newProdSize}
                      onChange={(e) => setNewProdSize(e.target.value)}
                      className="px-2 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Color"
                      value={newProdColor}
                      onChange={(e) => setNewProdColor(e.target.value)}
                      className="px-2 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                    />
                    <input
                      type="number"
                      placeholder="Stock"
                      value={newProdStock}
                      onChange={(e) => setNewProdStock(e.target.value)}
                      className="px-2 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                    />
                  </div>
                  <textarea
                    required
                    rows={2}
                    placeholder="Editorial product description"
                    value={newProdDesc}
                    onChange={(e) => setNewProdDesc(e.target.value)}
                    className="sm:col-span-2 lg:col-span-4 px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                </div>
                <Button type="submit" variant="primary" size="sm">
                  Publish Product
                </Button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-xs text-[#6E6961] tabular-nums">
                  {filteredProducts.length} product(s) in catalogue
                </p>
                <input
                  type="text"
                  aria-label="Filter catalog products"
                  placeholder="Filter by product name, category, or SKU..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  className="w-full sm:w-72 px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                />
              </div>

              <div className="space-y-6">
                {filteredProducts.map((p) => (
                  <div key={p.id} className="rounded-2xl border border-[#E5E0D8] p-6 bg-white space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#E5E0D8]">
                      <div className="flex items-center gap-3.5">
                        {(() => {
                          const thumbUrl =
                            p.primary_image ||
                            p.images?.find((img) => img.is_primary === 1)?.image_url ||
                            p.images?.[0]?.image_url;
                          return thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-14 rounded-xl object-cover border border-[#E5E0D8] bg-[#EFECE6] shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-14 rounded-xl border border-[#E5E0D8] bg-[#EFECE6] flex items-center justify-center text-[10px] text-[#8E887E] shrink-0">
                              NO IMG
                            </div>
                          );
                        })()}
                        <div>
                          <h3 className="text-base font-medium text-[#141311]">
                            {p.name}
                          </h3>
                          <p className="text-xs text-[#6E6961] tabular-nums">
                            {p.category_name} · Base {formatPrice(p.base_price_cents)}
                            {p.sale_price_cents
                              ? ` · Sale ${formatPrice(p.sale_price_cents)}`
                              : ''}
                            {p.is_featured ? ' · Featured' : ''}
                            {` · ${(p.images || []).length} image(s)`}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            if (managingImagesProdId === p.id) {
                              setManagingImagesProdId(null);
                            } else {
                              setManagingImagesProdId(p.id);
                              setImgDraftUrl('');
                              setImgDraftAlt(p.name);
                              setImgDraftColor('');
                              setImgDraftPrimary((p.images || []).length === 0);
                            }
                          }}
                        >
                          {managingImagesProdId === p.id ? 'Close Images' : 'Manage Images'}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            if (editingProdId === p.id) {
                              setEditingProdId(null);
                            } else {
                              setEditingProdId(p.id);
                              setEditBaseDollars(String(Math.round(p.base_price_cents / 100)));
                              setEditSaleDollars(
                                p.sale_price_cents
                                  ? String(Math.round(p.sale_price_cents / 100))
                                  : '',
                              );
                              setEditFeatured(Boolean(p.is_featured));
                            }
                          }}
                        >
                          {editingProdId === p.id ? 'Close Edit' : 'Edit Pricing'}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setAddingVarProdId(addingVarProdId === p.id ? null : p.id)
                          }
                        >
                          {addingVarProdId === p.id ? 'Close Variant' : 'Add Variant'}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setDeleteProdTarget(p)}
                        >
                          Delete Product
                        </Button>
                      </div>
                    </div>

                    {managingImagesProdId === p.id && (
                      <div className="p-4 rounded-2xl bg-[#F2EFEA] border border-[#E5E0D8] space-y-4">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#141311]">
                            Product Imagery ({(p.images || []).length})
                          </h4>
                          <span className="text-[11px] text-[#6E6961]">
                            Supports direct HTTPS URLs or JPEG/PNG/WebP uploads (up to 2 MB, persisted in DB)
                          </span>
                        </div>

                        {(p.images || []).length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {(p.images || []).map((img) => (
                              <div
                                key={img.id}
                                className="rounded-xl border border-[#E5E0D8] bg-white p-2.5 flex items-center gap-3"
                              >
                                <img
                                  src={img.image_url}
                                  alt={img.alt_text || p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-14 h-18 rounded-md object-cover border border-[#E5E0D8] shrink-0"
                                />
                                <div className="min-w-0 flex-1 space-y-1 text-xs">
                                  <p className="font-medium text-[#141311] truncate">
                                    {img.is_primary === 1 ? 'Primary Image' : 'Gallery Image'}
                                    {img.color_name ? ` · ${img.color_name}` : ''}
                                  </p>
                                  <p className="text-[11px] text-[#6E6961] truncate">
                                    {img.image_url.startsWith('data:')
                                      ? 'Uploaded raster (DB persisted)'
                                      : img.image_url}
                                  </p>
                                  <div className="flex gap-2 pt-1">
                                    {img.is_primary !== 1 && (
                                      <button
                                        type="button"
                                        onClick={() => void handleSetPrimaryImage(img.id)}
                                        className="px-3 py-1 rounded-full border border-[#DED8CE] text-[11px] hover:border-[#141311] transition-colors cursor-pointer"
                                      >
                                        Set Primary
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setDeleteImageTarget(img.id)}
                                      className="px-3 py-1 rounded-full border border-[#DED8CE] text-[11px] text-[#5C574F] hover:border-[#141311] transition-colors cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => void handleAddProductImage(e, p.id)}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-2 border-t border-[#E5E0D8]"
                        >
                          <div className="sm:col-span-5 space-y-1">
                            <label className="block text-[11px] text-[#5C574F]">
                              HTTPS Image URL or Upload File
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                required
                                aria-label={`Image URL for ${p.name}`}
                                placeholder="https://images.example.com/look.jpg"
                                value={imgDraftUrl}
                                onChange={(e) => setImgDraftUrl(e.target.value)}
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                              />
                              <label className="px-3.5 py-1.5 rounded-full border border-[#DED8CE] bg-white text-xs font-medium text-[#141311] hover:border-[#141311] transition-colors cursor-pointer whitespace-nowrap">
                                {uploadingProdImg ? 'Uploading...' : 'Upload'}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  aria-label={`Upload image file for ${p.name}`}
                                  onChange={(e) => void handleProductImageFileChange(e)}
                                  className="sr-only"
                                />
                              </label>
                            </div>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-[#5C574F] mb-1">
                              Color (optional)
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Camel"
                              value={imgDraftColor}
                              onChange={(e) => setImgDraftColor(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-[#5C574F] mb-1">
                              Alt Text
                            </label>
                            <input
                              type="text"
                              placeholder="Editorial view"
                              value={imgDraftAlt}
                              onChange={(e) => setImgDraftAlt(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                            />
                          </div>
                          <label className="sm:col-span-1 flex items-center gap-1.5 text-xs text-[#5C574F] pb-1.5">
                            <input
                              type="checkbox"
                              checked={imgDraftPrimary}
                              onChange={(e) => setImgDraftPrimary(e.target.checked)}
                            />
                            Primary
                          </label>
                          <Button type="submit" size="sm" className="sm:col-span-2">
                            Add Image
                          </Button>
                        </form>
                      </div>
                    )}

                    {editingProdId === p.id && (
                      <form
                        onSubmit={(e) => void handleSaveProductEdit(e, p.id)}
                        className="p-4 rounded-2xl bg-[#F2EFEA] border border-[#E5E0D8] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                      >
                        <div>
                          <label className="block text-xs text-[#5C574F] mb-1">
                            Base Price ($)
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            value={editBaseDollars}
                            onChange={(e) => setEditBaseDollars(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5C574F] mb-1">
                            Sale Price ($ optional)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editSaleDollars}
                            onChange={(e) => setEditSaleDollars(e.target.value)}
                            placeholder="None"
                            className="w-full px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs tabular-nums"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs text-[#5C574F] pb-1.5">
                          <input
                            type="checkbox"
                            checked={editFeatured}
                            onChange={(e) => setEditFeatured(e.target.checked)}
                          />
                          Featured on Home
                        </label>
                        <Button type="submit" size="sm">
                          Save Product
                        </Button>
                      </form>
                    )}

                    {addingVarProdId === p.id && (
                      <form
                        onSubmit={(e) => void handleAddVariant(e, p.id)}
                        className="p-4 rounded-2xl bg-[#F2EFEA] border border-[#E5E0D8] grid grid-cols-2 sm:grid-cols-6 gap-2 items-end"
                      >
                        <input
                          type="text"
                          required
                          placeholder="SKU"
                          aria-label="New variant SKU"
                          value={addVarSku}
                          onChange={(e) => setAddVarSku(e.target.value)}
                          className="px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs font-mono"
                        />
                        <input
                          type="text"
                          required
                          placeholder="Size"
                          aria-label="New variant size"
                          value={addVarSize}
                          onChange={(e) => setAddVarSize(e.target.value)}
                          className="px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                        />
                        <input
                          type="text"
                          required
                          placeholder="Color"
                          aria-label="New variant color"
                          value={addVarColor}
                          onChange={(e) => setAddVarColor(e.target.value)}
                          className="px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                        />
                        <input
                          type="text"
                          placeholder="#111111"
                          aria-label="New variant hex"
                          value={addVarHex}
                          onChange={(e) => setAddVarHex(e.target.value)}
                          className="px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs font-mono"
                        />
                        <input
                          type="number"
                          min={0}
                          required
                          aria-label="New variant stock"
                          value={addVarStock}
                          onChange={(e) => setAddVarStock(e.target.value)}
                          className="px-2.5 py-1.5 rounded-xl border border-[#DED8CE] bg-white text-xs tabular-nums"
                        />
                        <Button type="submit" size="sm">
                          Create SKU
                        </Button>
                      </form>
                    )}

                    {p.variants && p.variants.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="text-[#6E6961] border-b border-[#E5E0D8]">
                            <tr>
                              <th className="py-2">SKU</th>
                              <th className="py-2">Color</th>
                              <th className="py-2">Size</th>
                              <th className="py-2">Stock</th>
                              <th className="py-2 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F2EFEA]">
                            {p.variants.map((v) => (
                              <tr key={v.id}>
                                <td className="py-2 font-mono">{v.sku}</td>
                                <td className="py-2">{v.color_name}</td>
                                <td className="py-2">{v.size}</td>
                                <td className="py-2">
                                  <input
                                    type="number"
                                    min={0}
                                    aria-label={`Stock for ${v.sku}`}
                                    value={
                                      stockDrafts[v.id] !== undefined
                                        ? stockDrafts[v.id]
                                        : String(v.stock_quantity)
                                    }
                                    onChange={(e) =>
                                      setStockDrafts((prev) => ({
                                        ...prev,
                                        [v.id]: e.target.value,
                                      }))
                                    }
                                    className="w-20 px-2 py-1 rounded-xl border border-[#DED8CE] tabular-nums"
                                  />
                                </td>
                                <td className="py-2 text-right">
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() =>
                                      void handleUpdateStock(v.id, v.stock_quantity)
                                    }
                                  >
                                    Save Stock
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. CATEGORIES & COLLECTIONS */}
          {tab === 'taxonomy' && (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div className="rounded-2xl border border-[#E5E0D8] p-6 space-y-5 bg-white">
                <h2 className="font-display text-2xl text-[#141311]">Categories</h2>
                <form onSubmit={(e) => void handleCreateCategory(e)} className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="New category name"
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-[#DED8CE] text-xs"
                  />
                  <Button type="submit" size="sm">
                    Add
                  </Button>
                </form>
                <ul className="divide-y divide-[#E5E0D8] text-xs">
                  {categories.map((c) => (
                    <li key={c.id} className="py-3 flex justify-between">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-[#6E6961]">{c.product_count} products</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-[#E5E0D8] p-6 space-y-5 bg-white">
                <h2 className="font-display text-2xl text-[#141311]">Collections</h2>
                <form onSubmit={(e) => void handleCreateCollection(e)} className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Collection name"
                    value={colName}
                    onChange={(e) => setColName(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-[#DED8CE] text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Season"
                    value={colSeason}
                    onChange={(e) => setColSeason(e.target.value)}
                    className="w-24 px-3 py-2 rounded-xl border border-[#DED8CE] text-xs"
                  />
                  <Button type="submit" size="sm">
                    Add
                  </Button>
                </form>
                <ul className="divide-y divide-[#E5E0D8] text-xs">
                  {collections.map((col) => (
                    <li key={col.id} className="py-3 flex justify-between">
                      <span className="font-medium">
                        {col.name} ({col.season})
                      </span>
                      <span className="text-[#6E6961]">{col.product_count} products</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* 5. COUPONS */}
          {tab === 'coupons' && (
            <section className="space-y-8">
              <form
                onSubmit={(e) => void handleCreateCoupon(e)}
                className="rounded-2xl border border-[#E5E0D8] bg-[#F2EFEA] p-6 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs text-[#5C574F] mb-1">Code</label>
                  <input
                    type="text"
                    required
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="WINTER20"
                    className="w-full px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C574F] mb-1">Type</label>
                  <NovaSelect
                    aria-label="Coupon discount type"
                    value={couponType}
                    onChange={(val) =>
                      setCouponType(val === 'fixed' ? 'fixed' : 'percent')
                    }
                    options={[
                      { value: 'percent', label: 'Percent (%)' },
                      { value: 'fixed', label: 'Fixed ($ USD)' },
                    ]}
                    className="w-full text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C574F] mb-1">Value</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={couponValue}
                    onChange={(e) => setCouponValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C574F] mb-1">Min Order ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={couponMinDollars}
                    onChange={(e) => setCouponMinDollars(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DED8CE] bg-white text-xs"
                  />
                </div>
                <Button type="submit" size="sm">
                  Create Coupon
                </Button>
              </form>

              <div className="overflow-x-auto rounded-2xl border border-[#E5E0D8] bg-white">
                <table className="w-full text-xs text-left">
                <thead className="bg-[#F2EFEA] border-b border-[#E5E0D8]">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Discount</th>
                    <th className="px-4 py-3">Min Spend</th>
                    <th className="px-4 py-3">Uses</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D8]">
                  {coupons.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono font-medium">{c.code}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {c.discount_type === 'percent'
                          ? `${c.discount_value}%`
                          : formatPrice(c.discount_value)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatPrice(c.min_order_cents)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{c.used_count}</td>
                      <td className="px-4 py-3">
                        {c.is_active === 1 ? 'Active' : 'Paused'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void apiRequest(`/api/admin/coupons/${c.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isActive: c.is_active !== 1 }),
                            }).then(() => void loadTab('coupons'))
                          }
                        >
                          {c.is_active === 1 ? 'Pause' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>
          )}

          {/* 6. REVIEWS MODERATION */}
          {tab === 'reviews' && (
            <section className="space-y-4">
              {reviews.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-[#E5E0D8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white"
                >
                  <div className="space-y-1 text-xs">
                    <p className="font-medium text-[#141311]">
                      {r.product_name} · {r.rating}/5 · {r.title}
                    </p>
                    <p className="text-[#5C574F]">{r.body}</p>
                    <p className="text-[#8E887E]">
                      By {r.author_name} ({r.author_email}) · Status: {r.status}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void apiRequest(`/api/admin/reviews/${r.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'approved' }),
                        }).then(() => void loadTab('reviews'))
                      }
                    >
                      Approve
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void apiRequest(`/api/admin/reviews/${r.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'hidden' }),
                        }).then(() => void loadTab('reviews'))
                      }
                    >
                      Hide
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* 7. CUSTOMERS & STAFF */}
          {tab === 'users' && (
            <section className="space-y-8">
              {isAdmin && (
                <form
                  onSubmit={(e) => void handleCreateStaff(e)}
                  className="rounded-2xl border border-[#E5E0D8] bg-[#F2EFEA] p-6 space-y-4"
                >
                  <h2 className="font-display text-2xl text-[#141311]">
                    Provision Staff or Administrator Account
                  </h2>
                  {staffError && <Alert tone="error">{staffError}</Alert>}
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                    <div>
                      <label className="block text-xs text-[#5C574F] mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        placeholder="Staff Full Name"
                        value={staffName}
                        onChange={(e) => setStaffName(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#5C574F] mb-1">Email</label>
                      <input
                        type="email"
                        required
                        placeholder="Staff Email"
                        value={staffEmail}
                        onChange={(e) => setStaffEmail(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#DED8CE] bg-white text-xs"
                      />
                    </div>
                    <PasswordField
                      label="Password"
                      required
                      placeholder="8+ chars, mixed case & digit"
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      className="text-xs py-2"
                    />
                    <div>
                      <label className="block text-xs text-[#5C574F] mb-1">Role</label>
                      <NovaSelect
                        aria-label="Staff account role"
                        value={staffRole}
                        onChange={(val) =>
                          setStaffRole(val === 'admin' ? 'admin' : 'staff')
                        }
                        options={[
                          { value: 'staff', label: 'Staff' },
                          { value: 'admin', label: 'Administrator' },
                        ]}
                        className="w-full text-xs"
                      />
                    </div>
                    <Button type="submit" size="md">
                      Provision Staff
                    </Button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-2xl border border-[#E5E0D8] bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F2EFEA] border-b border-[#E5E0D8]">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Verification</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Orders</th>
                      <th className="px-4 py-3 text-right">Lifetime Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D8]">
                    {usersList.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <div className="font-medium">{u.full_name}</div>
                          <div className="text-[#6E6961]">{u.email}</div>
                        </td>
                        <td className="px-4 py-3 text-[#5C574F]">
                          {u.email_verified === 1 ? 'Verified' : 'Unverified'}
                        </td>
                        <td className="px-4 py-3">
                          {isAdmin && u.id !== user?.id ? (
                            <NovaSelect
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              onChange={(val) =>
                                void handleRoleChange(
                                  u.id,
                                  val as 'customer' | 'staff' | 'admin',
                                )
                              }
                              options={[
                                { value: 'customer', label: 'customer' },
                                { value: 'staff', label: 'staff' },
                                { value: 'admin', label: 'admin' },
                              ]}
                              className="text-xs min-w-[112px]"
                            />
                          ) : (
                            <span className="uppercase">{u.role}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums">{u.order_count}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPrice(u.lifetime_spend_cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 8. REPORTS & AUDIT LOGS */}
          {tab === 'reports' && (
            <section className="space-y-8">
              {salesReport && (
                <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white space-y-6">
                  <h2 className="font-display text-2xl text-[#141311]">
                    Category Sales Breakdown (Live vs Sample Seed)
                  </h2>
                  <CategoryRevenueChart rows={salesReport.byCategory} />
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-[#E5E0D8] text-[#6E6961]">
                      <tr>
                        <th className="py-2">Category</th>
                        <th className="py-2 text-right">Units Sold</th>
                        <th className="py-2 text-right">Live Revenue</th>
                        <th className="py-2 text-right">Sample Seed Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EFEA]">
                      {salesReport.byCategory.map((row) => (
                        <tr key={row.category_name}>
                          <td className="py-2.5 font-medium">{row.category_name}</td>
                          <td className="py-2.5 text-right tabular-nums">
                            {row.units_sold}
                          </td>
                          <td className="py-2.5 text-right tabular-nums">
                            {formatPrice(row.live_revenue_cents)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-[#6E6961]">
                            {formatPrice(row.sample_revenue_cents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {inventoryReport && (
                <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white">
                  <h2 className="font-display text-2xl text-[#141311] mb-4">
                    Recent Inventory Movements
                  </h2>
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-[#E5E0D8] text-[#6E6961]">
                      <tr>
                        <th className="py-2">SKU</th>
                        <th className="py-2">Product</th>
                        <th className="py-2">Delta</th>
                        <th className="py-2">Reason</th>
                        <th className="py-2">Reference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EFEA]">
                      {inventoryReport.movements.slice(0, 15).map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 font-mono">{m.sku}</td>
                          <td className="py-2">{m.product_name}</td>
                          <td className="py-2 tabular-nums font-medium">
                            {m.delta > 0 ? `+${m.delta}` : m.delta}
                          </td>
                          <td className="py-2 text-[#5C574F]">{m.reason}</td>
                          <td className="py-2 font-mono text-[#6E6961]">
                            {m.reference_id}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="rounded-2xl border border-[#E5E0D8] p-6 bg-white">
                <h2 className="font-display text-2xl text-[#141311] mb-4">
                  Administrative Activity Logs
                </h2>
                {!isAdmin ? (
                  <Alert tone="info">
                    Audit logs contain security-sensitive system events and require
                    administrator role clearance.
                  </Alert>
                ) : auditLogs.length === 0 ? (
                  <p className="text-xs text-[#6E6961]">
                    No administrative mutations recorded yet.
                  </p>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-[#E5E0D8] text-[#6E6961]">
                      <tr>
                        <th className="py-2">Timestamp</th>
                        <th className="py-2">Actor</th>
                        <th className="py-2">Action</th>
                        <th className="py-2">Entity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EFEA]">
                      {auditLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 text-[#6E6961]">{l.created_at}</td>
                          <td className="py-2">{l.actor_email}</td>
                          <td className="py-2 font-mono">{l.action}</td>
                          <td className="py-2">
                            {l.entity_type} #{l.entity_id}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Confirm Delete Product */}
      <ConfirmModal
        open={deleteProdTarget !== null}
        title="Delete product from catalogue?"
        description={
          deleteProdTarget
            ? `"${deleteProdTarget.name}" and all of its variants will be permanently removed.`
            : ''
        }
        confirmLabel="Delete Product"
        danger
        loading={deletingProd}
        onConfirm={confirmDeleteProduct}
        onCancel={() => setDeleteProdTarget(null)}
      />

      {/* Confirm Delete Product Image */}
      <ConfirmModal
        open={deleteImageTarget !== null}
        title="Delete product image?"
        description="This image will be removed from the product gallery."
        confirmLabel="Delete Image"
        danger
        loading={deletingImage}
        onConfirm={confirmDeleteProductImage}
        onCancel={() => setDeleteImageTarget(null)}
      />
    </main>
  );
}
