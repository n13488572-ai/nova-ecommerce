import { Check, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import {
  Alert,
  Button,
  ConfirmModal,
  EmptyState,
  PanelSkeleton,
  PasswordField,
  TextField,
} from '../components/ui';
import { useStore } from '../context/StoreContext';
import { type Address, type Order, type User, formatPrice } from '../types';
import {
  evaluatePasswordStrength,
  validateFullName,
  validatePasswordConfirmation,
  validatePasswordForRegistration,
  validateShippingAddress,
} from '../utils/validation';

type AccountTab = 'overview' | 'orders' | 'addresses' | 'profile';

export function AccountPage() {
  const {
    user,
    authLoaded,
    navigate,
    logout,
    refreshAuth,
    setSessionUser,
    notify,
  } = useStore();
  const [tab, setTab] = useState<AccountTab>('overview');

  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);

  // Email verification resend
  const [resendingVerif, setResendingVerif] = useState(false);
  const [devVerificationUrl, setDevVerificationUrl] = useState('');

  // Profile form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Security: Change password + Logout other devices
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [securityError, setSecurityError] = useState('');
  const [securitySuccess, setSecuritySuccess] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [logoutOthersOpen, setLogoutOthersOpen] = useState(false);
  const [loggingOutOthers, setLoggingOutOthers] = useState(false);

  // New Address form
  const [addrLabel, setAddrLabel] = useState('Residence');
  const [recipientName, setRecipientName] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('United States');
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [savingAddr, setSavingAddr] = useState(false);

  // Confirmation modals
  const [cancelOrderTarget, setCancelOrderTarget] = useState<string | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [deleteAddrTarget, setDeleteAddrTarget] = useState<Address | null>(null);
  const [deletingAddr, setDeletingAddr] = useState(false);

  useEffect(() => {
    if (authLoaded && !user) {
      navigate('/login?next=/account');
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

  const handleResendVerification = async () => {
    setResendingVerif(true);
    try {
      const res = await apiRequest<{
        message: string;
        devVerificationUrl?: string;
      }>('/api/auth/resend-verification', {
        method: 'POST',
      });
      if (res.devVerificationUrl) {
        setDevVerificationUrl(res.devVerificationUrl);
      }
      notify(res.message || 'Verification email dispatched.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to send verification email.',
        'error',
      );
    } finally {
      setResendingVerif(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateFullName(fullName);
    if (err) {
      notify(err, 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim(), phone: phone.trim() }),
      });
      await refreshAuth();
      notify('Profile updated.', 'success');
    } catch (errRes) {
      notify(
        errRes instanceof ApiError ? errRes.message : 'Unable to save profile.',
        'error',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError('');
    setSecuritySuccess('');
    if (!currentPassword) {
      setSecurityError('Enter your current password.');
      return;
    }
    const nextErr = validatePasswordForRegistration(newPassword);
    if (nextErr) {
      setSecurityError(nextErr);
      return;
    }
    const confErr = validatePasswordConfirmation(newPassword, confirmNewPassword);
    if (confErr) {
      setSecurityError(confErr);
      return;
    }
    setChangingPassword(true);
    try {
      const res = await apiRequest<{
        user: User;
        csrfToken: string;
        message: string;
      }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      setSessionUser(res.user, res.csrfToken);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSecuritySuccess(
        res.message || 'Password updated and other sessions invalidated.',
      );
      notify('Password updated across your account.', 'success');
    } catch (err) {
      setSecurityError(
        err instanceof ApiError ? err.message : 'Unable to update password.',
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutOtherDevices = async () => {
    setLoggingOutOthers(true);
    try {
      const res = await apiRequest<{
        message: string;
        user: User;
        csrfToken: string;
      }>('/api/auth/logout-all', {
        method: 'POST',
      });
      setSessionUser(res.user, res.csrfToken);
      setLogoutOthersOpen(false);
      notify(res.message || 'Other device sessions signed out.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to sign out other devices.',
        'error',
      );
    } finally {
      setLoggingOutOthers(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateShippingAddress({
      recipientName,
      line1,
      city,
      state: stateRegion,
      postalCode,
      country,
    });
    setAddrErrors(errs as Record<string, string>);
    if (Object.keys(errs).length > 0) return;

    setSavingAddr(true);
    try {
      const res = await apiRequest<{ address: Address }>('/api/auth/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label: addrLabel.trim() || 'Residence',
          recipientName: recipientName.trim(),
          line1: line1.trim(),
          city: city.trim(),
          state: stateRegion.trim(),
          postalCode: postalCode.trim(),
          country: country.trim(),
          isDefault: addresses.length === 0,
        }),
      });
      setAddresses((prev) => [res.address, ...prev]);
      setLine1('');
      setCity('');
      setStateRegion('');
      setPostalCode('');
      setAddrErrors({});
      notify('Address saved.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to save address.',
        'error',
      );
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSetDefaultAddress = async (id: number) => {
    try {
      await apiRequest(`/api/auth/addresses/${id}/default`, { method: 'PATCH' });
      setAddresses((prev) =>
        prev.map((a) => ({ ...a, is_default: a.id === id ? 1 : 0 })),
      );
      notify('Default shipping address updated.', 'success');
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to update default address.',
        'error',
      );
    }
  };

  const confirmDeleteAddress = async () => {
    if (!deleteAddrTarget) return;
    setDeletingAddr(true);
    try {
      await apiRequest(`/api/auth/addresses/${deleteAddrTarget.id}`, {
        method: 'DELETE',
      });
      setAddresses((prev) => prev.filter((a) => a.id !== deleteAddrTarget.id));
      setDeleteAddrTarget(null);
      notify('Address removed.', 'info');
    } catch {
      notify('Unable to remove address.', 'error');
    } finally {
      setDeletingAddr(false);
    }
  };

  const confirmCancelOrder = async () => {
    if (!cancelOrderTarget) return;
    setCancellingOrder(true);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${cancelOrderTarget}/cancel`,
        { method: 'POST' },
      );
      setOrders((prev) =>
        prev.map((o) =>
          o.order_number === cancelOrderTarget
            ? {
                ...o,
                status: res.order.status,
                payment_status: res.order.payment_status,
              }
            : o,
        ),
      );
      notify(
        `Order ${cancelOrderTarget} cancelled and variant stock restored.`,
        'info',
      );
      setCancelOrderTarget(null);
    } catch (err) {
      notify(
        err instanceof ApiError ? err.message : 'Unable to cancel order.',
        'error',
      );
    } finally {
      setCancellingOrder(false);
    }
  };

  if (!authLoaded) {
    return (
      <main className="max-w-[1320px] mx-auto px-5 sm:px-8 py-16">
        <PanelSkeleton rows={5} />
      </main>
    );
  }

  if (!user) return null;

  const strength = evaluatePasswordStrength(newPassword);
  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <main className="max-w-[1320px] mx-auto px-5 sm:px-8 pt-10 pb-20">
      {/* Client Identity Header */}
      <div className="rounded-3xl border border-[#E5E0D8] bg-white p-7 sm:p-9 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div
            aria-hidden="true"
            className="w-14 h-14 rounded-full bg-[#141311] text-[#FAF9F7] flex items-center justify-center font-display text-lg font-medium shrink-0"
          >
            {initials || 'NV'}
          </div>
          <div>
            <p className="text-xs text-[#6E6961]">
              Client Account · {user.role === 'admin' ? 'Administrator' : user.role === 'staff' ? 'Staff' : 'Member'} ·{' '}
              {user.emailVerified ? 'Verified Email' : 'Verification Pending'}
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl font-medium text-[#141311]">
              {user.fullName}
            </h1>
            <p className="mt-0.5 text-xs text-[#6E6961]">{user.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(user.role === 'admin' || user.role === 'staff') && (
            <Button variant="primary" size="sm" onClick={() => navigate('/admin')}>
              Open Admin Console
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => void logout()}>
            Sign Out
          </Button>
        </div>
      </div>

      {/* Email Verification Prompt */}
      {!user.emailVerified && (
        <div className="mt-6">
          <Alert tone="warning" title="Verify your email address">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[#4F4A43]">
                Confirm ownership of <strong>{user.email}</strong> to secure order updates
                and account recovery.
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={resendingVerif}
                  onClick={() => void handleResendVerification()}
                >
                  {resendingVerif ? 'Sending...' : 'Resend Verification'}
                </Button>
                {devVerificationUrl && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => navigate(devVerificationUrl)}
                  >
                    Open Dev Verification Link
                  </Button>
                )}
              </div>
            </div>
          </Alert>
        </div>
      )}

      {/* Segmented Account Navigation */}
      <div className="py-7 overflow-x-auto">
        <div
          className="inline-flex items-center gap-1 p-1 rounded-full bg-[#EFECE6]"
          role="tablist"
          aria-label="Account sections"
        >
          {[
            { id: 'overview' as const, label: 'Overview' },
            { id: 'orders' as const, label: `Order History (${orders.length})` },
            { id: 'addresses' as const, label: `Saved Addresses (${addresses.length})` },
            { id: 'profile' as const, label: 'Profile & Security' },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`px-5 py-2 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#141311] text-[#FAF9F7] shadow-xs'
                    : 'text-[#5C574F] hover:text-[#141311]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <PanelSkeleton rows={5} />
      ) : tab === 'overview' ? (
        <section className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-white flex flex-col justify-between">
              <div>
                <p className="text-xs text-[#6E6961]">Orders Placed</p>
                <p className="mt-2 font-display text-4xl font-medium text-[#141311] tabular-nums">
                  {orders.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('orders')}
                className="mt-5 text-xs font-medium text-[#141311] hover:opacity-75 underline underline-offset-4 self-start cursor-pointer"
              >
                Review order history →
              </button>
            </div>

            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-white flex flex-col justify-between">
              <div>
                <p className="text-xs text-[#6E6961]">Saved Delivery Addresses</p>
                <p className="mt-2 font-display text-4xl font-medium text-[#141311] tabular-nums">
                  {addresses.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('addresses')}
                className="mt-5 text-xs font-medium text-[#141311] hover:opacity-75 underline underline-offset-4 self-start cursor-pointer"
              >
                Manage addresses →
              </button>
            </div>

            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-[#F2EFEA] flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#6E6961]">
                  <ShieldCheck className="w-4 h-4 text-[#141311]" />
                  <span>Security Status</span>
                </div>
                <p className="mt-2 font-display text-2xl font-medium text-[#141311]">
                  {user.emailVerified ? 'Verified Account' : 'Verification Pending'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('profile')}
                className="mt-5 text-xs font-medium text-[#141311] hover:opacity-75 underline underline-offset-4 self-start cursor-pointer"
              >
                Manage password &amp; sessions →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-white space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-medium text-[#141311]">
                  Recent Order
                </h2>
                {orders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab('orders')}
                    className="text-xs font-medium text-[#141311] underline underline-offset-4 cursor-pointer"
                  >
                    All Orders
                  </button>
                )}
              </div>
              {orders.length === 0 ? (
                <p className="text-sm text-[#6E6961]">
                  No orders have been placed on this account yet.
                </p>
              ) : (
                <div className="pt-4 border-t border-[#E5E0D8] space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-medium text-[#141311] text-sm">
                      {orders[0].order_number}
                    </span>
                    <span className="tabular-nums font-semibold text-sm text-[#141311]">
                      {formatPrice(orders[0].total_cents)}
                    </span>
                  </div>
                  <p className="text-[#6E6961] uppercase tracking-wider">
                    Status: {orders[0].status} · Payment: {orders[0].payment_status}
                  </p>
                  <p className="text-[#6E6961]">
                    Placed on {orders[0].created_at.slice(0, 10)}
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-[#F2EFEA] flex flex-col justify-between gap-5">
              <div>
                <h2 className="font-display text-2xl font-medium text-[#141311]">
                  Primary Delivery Destination
                </h2>
                {addresses.length === 0 ? (
                  <p className="mt-3 text-sm text-[#6E6961]">
                    Add a residence or studio address to streamline checkout.
                  </p>
                ) : (
                  (() => {
                    const def = addresses.find((a) => a.is_default === 1) || addresses[0];
                    return (
                      <div className="mt-4 pt-4 border-t border-[#DED8CE] text-sm space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6961]">
                          {def.label}
                        </p>
                        <p className="font-medium text-[#141311]">{def.recipient_name}</p>
                        <p className="text-[#5C574F]">{def.line1}</p>
                        <p className="text-[#5C574F]">
                          {def.city}, {def.state} {def.postal_code}
                        </p>
                      </div>
                    );
                  })()
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setTab('addresses')}
                className="self-start"
              >
                {addresses.length === 0 ? 'Add Address' : 'Update Addresses'}
              </Button>
            </div>
          </div>
        </section>
      ) : tab === 'orders' ? (
        <section className="space-y-6">
          {orders.length === 0 ? (
            <EmptyState
              title="No orders placed yet"
              description="Explore our collection and place an order to track its fulfillment status here."
              actionLabel="Explore Catalogue"
              onAction={() => navigate('/shop')}
            />
          ) : (
            orders.map((order) => (
              <article
                key={order.id}
                className="rounded-3xl border border-[#E5E0D8] p-7 space-y-4 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E0D8]">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#6E6961]">
                      <span className="font-mono text-[#141311] font-medium">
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
                    <p className="mt-1 text-xs uppercase tracking-wider text-[#141311] font-medium">
                      Order: {order.status} · Payment: {order.payment_status}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="text-base font-semibold tabular-nums">
                      {formatPrice(order.total_cents)}
                    </span>
                    {(order.status === 'pending' ||
                      order.status === 'processing') && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setCancelOrderTarget(order.order_number)}
                      >
                        Cancel Order
                      </Button>
                    )}
                  </div>
                </div>

                {order.items && (
                  <ul className="divide-y divide-[#F2EFEA] text-xs">
                    {order.items.map((item) => (
                      <li
                        key={item.id}
                        className="py-3 flex items-center justify-between gap-4"
                      >
                        <div>
                          <span className="font-medium text-[#141311]">
                            {item.product_name_snapshot}
                          </span>{' '}
                          <span className="text-[#6E6961]">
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
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            {addresses.length === 0 ? (
              <EmptyState
                title="No saved delivery addresses"
                description="Save a residence or studio address for faster checkout."
              />
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="rounded-3xl border border-[#E5E0D8] p-6 flex items-start justify-between gap-4 bg-white"
                >
                  <div className="text-sm space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6961]">
                      {addr.label}
                      {addr.is_default === 1 ? ' · Default' : ''}
                    </p>
                    <p className="font-medium text-[#141311]">
                      {addr.recipient_name}
                    </p>
                    <p className="text-[#5C574F]">
                      {addr.line1}
                      {addr.line2 ? `, ${addr.line2}` : ''}
                    </p>
                    <p className="text-[#5C574F]">
                      {addr.city}, {addr.state} {addr.postal_code}, {addr.country}
                    </p>
                    {addr.is_default !== 1 && (
                      <button
                        type="button"
                        onClick={() => void handleSetDefaultAddress(addr.id)}
                        className="pt-1.5 text-xs font-medium text-[#141311] underline underline-offset-4 cursor-pointer"
                      >
                        Set as default
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteAddrTarget(addr)}
                    aria-label={`Delete ${addr.label} address`}
                    className="p-2 rounded-full text-[#8C857B] hover:text-[#141311] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            noValidate
            onSubmit={(e) => void handleAddAddress(e)}
            className="lg:col-span-5 rounded-3xl border border-[#E5E0D8] bg-[#F2EFEA] p-7 space-y-4"
          >
            <h2 className="font-display text-2xl font-medium text-[#141311]">
              Add New Address
            </h2>
            <TextField
              label="Label"
              placeholder="Residence, Studio"
              required
              value={addrLabel}
              onChange={(e) => setAddrLabel(e.target.value)}
            />
            <TextField
              label="Recipient Name"
              required
              value={recipientName}
              onChange={(e) => {
                setRecipientName(e.target.value);
                setAddrErrors((p) => ({ ...p, recipientName: '' }));
              }}
              error={addrErrors.recipientName}
            />
            <TextField
              label="Street Address"
              required
              value={line1}
              onChange={(e) => {
                setLine1(e.target.value);
                setAddrErrors((p) => ({ ...p, line1: '' }));
              }}
              error={addrErrors.line1}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="City"
                required
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setAddrErrors((p) => ({ ...p, city: '' }));
                }}
                error={addrErrors.city}
              />
              <TextField
                label="State"
                value={stateRegion}
                onChange={(e) => setStateRegion(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Postal Code"
                required
                value={postalCode}
                onChange={(e) => {
                  setPostalCode(e.target.value);
                  setAddrErrors((p) => ({ ...p, postalCode: '' }));
                }}
                error={addrErrors.postalCode}
              />
              <TextField
                label="Country"
                required
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value);
                  setAddrErrors((p) => ({ ...p, country: '' }));
                }}
                error={addrErrors.country}
              />
            </div>
            <Button type="submit" variant="primary" size="md" fullWidth loading={savingAddr}>
              {savingAddr ? 'Saving...' : 'Save Address'}
            </Button>
          </form>
        </section>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="lg:col-span-5 rounded-3xl border border-[#E5E0D8] p-7 space-y-4 bg-white"
          >
            <h2 className="font-display text-2xl font-medium text-[#141311]">
              Personal Details
            </h2>
            <TextField
              id="acc-name"
              label="Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <TextField
              id="acc-phone"
              label="Phone Number"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Button type="submit" variant="primary" size="md" loading={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </Button>
          </form>

          <div className="lg:col-span-7 space-y-6">
            <form
              noValidate
              onSubmit={(e) => void handleChangePassword(e)}
              className="rounded-3xl border border-[#E5E0D8] p-7 space-y-4 bg-white"
            >
              <h2 className="font-display text-2xl font-medium text-[#141311]">
                Change Password
              </h2>
              {securityError && <Alert tone="error">{securityError}</Alert>}
              {securitySuccess && <Alert tone="success">{securitySuccess}</Alert>}

              <PasswordField
                id="sec-current-pw"
                label="Current Password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />

              <PasswordField
                id="sec-new-pw"
                label="New Password"
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />

              {newPassword && (
                <div className="rounded-2xl border border-[#E5E0D8] bg-[#F2EFEA] p-3.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#6E6961]">Password strength</span>
                    <span className="font-medium text-[#141311]">{strength.label}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[#5C574F]">
                    <span className="flex items-center gap-1.5">
                      <Check
                        className={`w-3 h-3 ${
                          strength.minLength ? 'text-[#141311]' : 'text-[#C2BBB0]'
                        }`}
                      />
                      8+ characters
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Check
                        className={`w-3 h-3 ${
                          strength.hasUpper ? 'text-[#141311]' : 'text-[#C2BBB0]'
                        }`}
                      />
                      Uppercase letter
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Check
                        className={`w-3 h-3 ${
                          strength.hasLower ? 'text-[#141311]' : 'text-[#C2BBB0]'
                        }`}
                      />
                      Lowercase letter
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Check
                        className={`w-3 h-3 ${
                          strength.hasDigit ? 'text-[#141311]' : 'text-[#C2BBB0]'
                        }`}
                      />
                      At least one number
                    </span>
                  </div>
                </div>
              )}

              <PasswordField
                id="sec-confirm-pw"
                label="Confirm New Password"
                required
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />

              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={changingPassword}
              >
                {changingPassword ? 'Updating Password...' : 'Update Password'}
              </Button>
            </form>

            <div className="rounded-3xl border border-[#E5E0D8] p-7 bg-[#F2EFEA] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#141311]">
                  Active Sessions
                </h3>
                <p className="mt-1 text-xs text-[#6E6961]">
                  Revoke all other signed-in browsers and devices while keeping your
                  current session active.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setLogoutOthersOpen(true)}
                className="shrink-0"
              >
                Sign Out Other Devices
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Confirm Order Cancellation */}
      <ConfirmModal
        open={cancelOrderTarget !== null}
        title="Cancel this order?"
        description={`Order ${cancelOrderTarget || ''} will be marked cancelled and all reserved variant stock will be restored immediately.`}
        confirmLabel="Cancel Order"
        danger
        loading={cancellingOrder}
        onConfirm={confirmCancelOrder}
        onCancel={() => setCancelOrderTarget(null)}
      />

      {/* Confirm Address Deletion */}
      <ConfirmModal
        open={deleteAddrTarget !== null}
        title="Remove saved address?"
        description={
          deleteAddrTarget
            ? `Remove "${deleteAddrTarget.label}" (${deleteAddrTarget.line1}) from your saved addresses?`
            : ''
        }
        confirmLabel="Remove Address"
        danger
        loading={deletingAddr}
        onConfirm={confirmDeleteAddress}
        onCancel={() => setDeleteAddrTarget(null)}
      />

      {/* Confirm Sign Out Other Devices */}
      <ConfirmModal
        open={logoutOthersOpen}
        title="Sign out all other devices?"
        description="Every other active session for your account will be terminated immediately. Your current browser will remain signed in."
        confirmLabel="Sign Out Others"
        loading={loggingOutOthers}
        onConfirm={handleLogoutOtherDevices}
        onCancel={() => setLogoutOthersOpen(false)}
      />
    </main>
  );
}
