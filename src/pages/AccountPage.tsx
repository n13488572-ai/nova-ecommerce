import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { useStore } from '../context/StoreContext';
import { type Address, type Order, formatPrice } from '../types';

export function AccountPage() {
  const { user, authLoaded, navigate, logout, refreshAuth, notify } = useStore();
  const [tab, setTab] = useState<'orders' | 'addresses' | 'profile'>('orders');

  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);

  // Profile form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');

  // New Address form
  const [addrLabel, setAddrLabel] = useState('Residence');
  const [recipientName, setRecipientName] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('United States');

  useEffect(() => {
    if (authLoaded && !user) {
      navigate('/login');
      return;
    }
    if (!user) return;
    setFullName(user.fullName);
    setPhone(user.phone);
    setRecipientName(user.fullName);

    Promise.all([
      apiRequest<{ orders: Order[] }>('/api/orders'),
      apiRequest<{ addresses: Address[] }>('/api/auth/addresses'),
    ])
      .then(([ordRes, addrRes]) => {
        setOrders(ordRes.orders);
        setAddresses(addrRes.addresses);
      })
      .finally(() => setLoading(false));
  }, [authLoaded, user, navigate]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone }),
      });
      await refreshAuth();
      notify('Profile updated.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to save profile.',
        'error',
      );
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ address: Address }>('/api/auth/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label: addrLabel,
          recipientName,
          line1,
          city,
          state: stateRegion,
          postalCode,
          country,
          isDefault: addresses.length === 0,
        }),
      });
      setAddresses((prev) => [res.address, ...prev]);
      setLine1('');
      setCity('');
      setStateRegion('');
      setPostalCode('');
      notify('Address saved.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to save address.',
        'error',
      );
    }
  };

  const handleDeleteAddress = async (id: number) => {
    try {
      await apiRequest(`/api/auth/addresses/${id}`, { method: 'DELETE' });
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      notify('Address removed.', 'info');
    } catch {
      notify('Unable to remove address.', 'error');
    }
  };

  const handleCancelOrder = async (orderNumber: string) => {
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderNumber}/cancel`,
        { method: 'POST' },
      );
      setOrders((prev) =>
        prev.map((o) =>
          o.order_number === orderNumber
            ? { ...o, status: res.order.status, payment_status: res.order.payment_status }
            : o,
        ),
      );
      notify(`Order ${orderNumber} cancelled and stock restored.`, 'info');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to cancel order.',
        'error',
      );
    }
  };

  if (!user) return null;

  return (
    <main className="max-w-[1320px] mx-auto px-6 pt-12 pb-20">
      <div className="pb-6 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            Client Account · {user.role.toUpperCase()}
          </p>
          <h1 className="mt-1.5 font-display text-4xl font-medium text-[#111111]">
            {user.fullName}
          </h1>
          <p className="mt-1 text-xs text-zinc-500">{user.email}</p>
        </div>

        <div className="flex items-center gap-3">
          {(user.role === 'admin' || user.role === 'staff') && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 bg-[#111111] text-white text-xs font-medium hover:bg-zinc-800"
            >
              Open Admin Console
            </button>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="px-4 py-2 border border-zinc-300 text-xs font-medium text-[#111111] hover:border-[#111111]"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="py-4 border-b border-zinc-200 flex gap-2">
        {[
          { id: 'orders' as const, label: `Order History (${orders.length})` },
          { id: 'addresses' as const, label: `Addresses (${addresses.length})` },
          { id: 'profile' as const, label: 'Profile Settings' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 text-xs font-medium ${
              tab === item.id
                ? 'bg-[#111111] text-white'
                : 'bg-[#F4F4F5] text-zinc-700 hover:text-[#111111]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-12 text-sm text-zinc-500">Loading account data...</div>
      ) : tab === 'orders' ? (
        <section className="mt-8 space-y-6">
          {orders.length === 0 ? (
            <div className="py-12 border border-zinc-200 bg-[#F7F7F7] text-center">
              <p className="font-display text-2xl text-[#111111]">
                No orders placed yet
              </p>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="mt-4 px-5 py-2.5 bg-[#111111] text-white text-xs font-medium"
              >
                Explore Catalogue
              </button>
            </div>
          ) : (
            orders.map((order) => (
              <article
                key={order.id}
                className="border border-zinc-200 p-6 space-y-4 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-200">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      <span className="font-mono text-[#111111] font-medium">
                        {order.order_number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{order.created_at.slice(0, 10)}</span>
                      {order.is_sample_data === 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Sample Seed Order</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-xs uppercase tracking-wider text-[#111111] font-medium">
                      Order: {order.status} · Payment: {order.payment_status}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="text-base font-semibold tabular-nums">
                      {formatPrice(order.total_cents)}
                    </span>
                    {(order.status === 'pending' ||
                      order.status === 'processing') && (
                      <button
                        type="button"
                        onClick={() => void handleCancelOrder(order.order_number)}
                        className="px-3.5 py-1.5 border border-zinc-300 text-xs font-medium hover:border-[#111111]"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>

                {order.items && (
                  <ul className="divide-y divide-zinc-100 text-xs">
                    {order.items.map((item) => (
                      <li
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-4"
                      >
                        <div>
                          <span className="font-medium text-[#111111]">
                            {item.product_name_snapshot}
                          </span>{' '}
                          <span className="text-zinc-500">
                            ({item.color_snapshot} / Size {item.size_snapshot}) ×{' '}
                            {item.quantity}
                          </span>
                        </div>
                        <span className="tabular-nums font-medium">
                          {formatPrice(item.line_total_cents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))
          )}
        </section>
      ) : tab === 'addresses' ? (
        <section className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-4">
            {addresses.length === 0 ? (
              <p className="text-sm text-zinc-500">No saved delivery addresses.</p>
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="border border-zinc-200 p-5 flex items-start justify-between gap-4"
                >
                  <div className="text-sm space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                      {addr.label}
                      {addr.is_default === 1 ? ' · Default' : ''}
                    </p>
                    <p className="font-medium text-[#111111]">
                      {addr.recipient_name}
                    </p>
                    <p className="text-zinc-600">
                      {addr.line1}
                      {addr.line2 ? `, ${addr.line2}` : ''}
                    </p>
                    <p className="text-zinc-600">
                      {addr.city}, {addr.state} {addr.postal_code}, {addr.country}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAddress(addr.id)}
                    aria-label={`Delete ${addr.label} address`}
                    className="p-2 text-zinc-400 hover:text-[#111111]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => void handleAddAddress(e)}
            className="lg:col-span-5 border border-zinc-200 bg-[#F7F7F7] p-6 space-y-4"
          >
            <h2 className="font-display text-2xl text-[#111111]">
              Add New Address
            </h2>
            <input
              type="text"
              required
              placeholder="Label (e.g. Residence, Studio)"
              value={addrLabel}
              onChange={(e) => setAddrLabel(e.target.value)}
              className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
            />
            <input
              type="text"
              required
              placeholder="Recipient Name"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
            />
            <input
              type="text"
              required
              placeholder="Street Address"
              value={line1}
              onChange={(e) => setLine1(e.target.value)}
              className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
              />
              <input
                type="text"
                placeholder="State"
                value={stateRegion}
                onChange={(e) => setStateRegion(e.target.value)}
                className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Postal Code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
              />
              <input
                type="text"
                required
                placeholder="Country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 border border-zinc-300 bg-white text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 bg-[#111111] text-white text-xs font-medium"
            >
              Save Address
            </button>
          </form>
        </section>
      ) : (
        <section className="mt-8 max-w-md">
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="border border-zinc-200 p-6 space-y-4 bg-white"
          >
            <h2 className="font-display text-2xl text-[#111111]">
              Personal Details
            </h2>
            <div>
              <label htmlFor="acc-name" className="block text-xs text-zinc-600 mb-1">
                Full Name
              </label>
              <input
                id="acc-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="acc-phone" className="block text-xs text-zinc-600 mb-1">
                Phone Number
              </label>
              <input
                id="acc-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-6 py-2.5 bg-[#111111] text-white text-xs font-medium"
            >
              Save Changes
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
