import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { useStore } from '../context/StoreContext';
import type { User } from '../types';

export function LoginPage() {
  const { navigate, setSessionUser, notify } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // First-run administrator claim check
  const [adminExists, setAdminExists] = useState(true);
  const [showBootstrap, setShowBootstrap] = useState(false);
  const [bootName, setBootName] = useState('');
  const [bootEmail, setBootEmail] = useState('');
  const [bootPassword, setBootPassword] = useState('');

  useEffect(() => {
    apiRequest<{ adminExists: boolean }>('/api/auth/admin-bootstrap-status')
      .then((res) => setAdminExists(res.adminExists))
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ user: User; csrfToken: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        },
      );
      setSessionUser(res.user, res.csrfToken);
      notify(`Welcome back, ${res.user.fullName}.`, 'success');
      navigate(
        res.user.role === 'admin' || res.user.role === 'staff'
          ? '/admin'
          : '/account',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ user: User; csrfToken: string }>(
        '/api/auth/admin-bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: bootName,
            email: bootEmail,
            password: bootPassword,
          }),
        },
      );
      setSessionUser(res.user, res.csrfToken);
      notify('Initial administrator account claimed and active.', 'success');
      navigate('/admin');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to claim administrator account.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-6 py-16">
      <div className="border border-zinc-200 p-8 bg-white">
        <p className="text-xs tracking-widest uppercase text-zinc-500">
          Client Access
        </p>
        <h1 className="mt-1.5 font-display text-3xl font-medium text-[#111111]">
          Sign In to NOVA
        </h1>

        {error && (
          <div role="alert" className="mt-4 p-3 border border-[#111111] bg-zinc-50 text-xs text-[#111111]">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleLogin(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs text-zinc-600 mb-1">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs text-zinc-600 mb-1">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-5 pt-5 border-t border-zinc-200 flex items-center justify-between text-xs">
          <a
            href="/register"
            onClick={(e) => {
              e.preventDefault();
              navigate('/register');
            }}
            className="text-[#111111] underline underline-offset-4"
          >
            Create Account
          </a>
          <a
            href="/forgot-password"
            onClick={(e) => {
              e.preventDefault();
              navigate('/forgot-password');
            }}
            className="text-zinc-600 hover:text-[#111111]"
          >
            Forgot password?
          </a>
        </div>

        {/* Sample Customer Quick-Fill for Verification */}
        <div className="mt-6 pt-5 border-t border-zinc-200 text-xs text-zinc-500 space-y-2">
          <p className="font-medium text-[#111111]">Sample Customer Preview</p>
          <p>Explore saved orders and addresses with the seeded demo client.</p>
          <button
            type="button"
            onClick={() => {
              setEmail('claire.dubois@example.com');
              setPassword('NovaDemo2026!');
            }}
            className="px-3 py-1.5 border border-zinc-300 text-[#111111] hover:border-[#111111]"
          >
            Fill Demo Customer Credentials
          </button>
        </div>

        {/* First-Run Admin Claim Form (only shown when no admin exists yet) */}
        {!adminExists && (
          <div className="mt-6 pt-5 border-t border-zinc-200">
            {!showBootstrap ? (
              <div className="space-y-2 text-xs">
                <p className="font-medium text-[#111111]">
                  First-Run Store Setup
                </p>
                <p className="text-zinc-500">
                  No administrator account has been claimed yet. Claim the
                  initial administrator seat to manage inventory and orders.
                </p>
                <button
                  type="button"
                  onClick={() => setShowBootstrap(true)}
                  className="px-3.5 py-2 bg-[#111111] text-white text-xs font-medium"
                >
                  Claim Initial Administrator
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleBootstrapAdmin(e)}
                className="space-y-3 bg-[#F7F7F7] p-4 border border-zinc-200"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-[#111111]">
                  Claim Administrator Account
                </p>
                <input
                  type="text"
                  required
                  placeholder="Administrator Full Name"
                  value={bootName}
                  onChange={(e) => setBootName(e.target.value)}
                  className="w-full px-3 py-2 border border-zinc-300 bg-white text-xs"
                />
                <input
                  type="email"
                  required
                  placeholder="Admin Email"
                  value={bootEmail}
                  onChange={(e) => setBootEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-zinc-300 bg-white text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Password (8+ characters)"
                  value={bootPassword}
                  onChange={(e) => setBootPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-zinc-300 bg-white text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2 bg-[#111111] text-white text-xs font-medium"
                  >
                    Create Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBootstrap(false)}
                    className="px-3 py-2 border border-zinc-300 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export function RegisterPage() {
  const { navigate, setSessionUser, notify } = useStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ user: User; csrfToken: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({ fullName, email, phone, password }),
        },
      );
      setSessionUser(res.user, res.csrfToken);
      notify('Account created. Welcome to NOVA.', 'success');
      navigate('/account');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to create account.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-6 py-16">
      <div className="border border-zinc-200 p-8 bg-white">
        <p className="text-xs tracking-widest uppercase text-zinc-500">
          Membership
        </p>
        <h1 className="mt-1.5 font-display text-3xl font-medium text-[#111111]">
          Create Account
        </h1>

        {error && (
          <div role="alert" className="mt-4 p-3 border border-[#111111] bg-zinc-50 text-xs text-[#111111]">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-xs text-zinc-600 mb-1">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="reg-email" className="block text-xs text-zinc-600 mb-1">
              Email Address
            </label>
            <input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="reg-phone" className="block text-xs text-zinc-600 mb-1">
              Phone (Optional)
            </label>
            <input
              id="reg-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="reg-password" className="block text-xs text-zinc-600 mb-1">
              Password (minimum 8 characters)
            </label>
            <input
              id="reg-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <div className="mt-5 pt-5 border-t border-zinc-200 text-xs text-zinc-600">
          Already registered?{' '}
          <a
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              navigate('/login');
            }}
            className="text-[#111111] underline underline-offset-4"
          >
            Sign In
          </a>
        </div>
      </div>
    </main>
  );
}

export function ForgotPasswordPage() {
  const { navigate, notify } = useStore();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devTokenNotice, setDevTokenNotice] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await apiRequest<{ message: string; devResetToken?: string }>(
        '/api/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        },
      );
      setMessage(res.message);
      if (res.devResetToken) {
        setDevTokenNotice(res.devResetToken);
        setToken(res.devResetToken);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Request failed.');
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(
        '/api/auth/reset-password',
        {
          method: 'POST',
          body: JSON.stringify({ token, newPassword }),
        },
      );
      notify(res.message, 'success');
      navigate('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset failed.');
    }
  };

  return (
    <main className="max-w-md mx-auto px-6 py-16">
      <div className="border border-zinc-200 p-8 bg-white space-y-6">
        <div>
          <p className="text-xs tracking-widest uppercase text-zinc-500">
            Account Recovery
          </p>
          <h1 className="mt-1.5 font-display text-3xl font-medium text-[#111111]">
            Reset Password
          </h1>
        </div>

        {error && (
          <div role="alert" className="p-3 border border-[#111111] bg-zinc-50 text-xs">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 border border-zinc-300 bg-[#F7F7F7] text-xs space-y-1">
            <p>{message}</p>
            {devTokenNotice && (
              <p className="font-mono text-[#111111]">
                Development recovery token: {devTokenNotice}
              </p>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-3">
          <label htmlFor="fp-email" className="block text-xs text-zinc-600">
            Step 1 — Request Recovery Token
          </label>
          <input
            id="fp-email"
            type="email"
            required
            placeholder="Account email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm"
          />
          <button
            type="submit"
            className="w-full py-2.5 border border-[#111111] text-xs font-medium hover:bg-zinc-50"
          >
            Send Recovery Token
          </button>
        </form>

        <form
          onSubmit={(e) => void handleCompleteReset(e)}
          className="space-y-3 pt-5 border-t border-zinc-200"
        >
          <p className="text-xs text-zinc-600">
            Step 2 — Set New Password
          </p>
          <input
            type="text"
            required
            placeholder="Recovery token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm font-mono"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="New password (8+ characters)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-zinc-300 text-sm"
          />
          <button
            type="submit"
            className="w-full py-3 bg-[#111111] text-white text-sm font-medium hover:bg-zinc-800"
          >
            Update Password
          </button>
        </form>
      </div>
    </main>
  );
}
