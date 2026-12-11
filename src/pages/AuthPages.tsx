import { Check, Circle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../api';
import { Alert, Button, Modal, PasswordField, TextField } from '../components/ui';
import { useStore } from '../context/StoreContext';
import type { User } from '../types';
import {
  evaluatePasswordStrength,
  validateEmail,
  validateFullName,
  validatePasswordConfirmation,
  validatePasswordForRegistration,
} from '../utils/validation';

function getSafeNextPath(): string | null {
  const params = new URLSearchParams(window.location.search);
  const next = params.get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) {
    return next;
  }
  return null;
}

function PasswordStrengthChecklist({ password }: { password: string }) {
  const strength = evaluatePasswordStrength(password);
  const rules = [
    { ok: strength.minLength, label: 'At least 8 characters' },
    { ok: strength.hasUpper, label: 'One uppercase letter' },
    { ok: strength.hasLower, label: 'One lowercase letter' },
    { ok: strength.hasDigit, label: 'One number' },
  ];

  return (
    <div className="rounded-2xl border border-[#E5E0D8] bg-[#F2EFEA] p-3.5 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#6E6961] uppercase tracking-wider">Password Strength</span>
        <span className="font-medium text-[#141311]">{password ? strength.label : 'Required'}</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {rules.map((rule) => (
          <div
            key={rule.label}
            className={`flex items-center gap-1.5 text-[11px] ${
              rule.ok ? 'text-[#141311]' : 'text-[#6E6961]'
            }`}
          >
            {rule.ok ? (
              <Check className="w-3 h-3 shrink-0 text-emerald-700" />
            ) : (
              <Circle className="w-2.5 h-2.5 shrink-0 text-[#9A948B]" />
            )}
            <span>{rule.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LoginPage() {
  const { navigate, setSessionUser, notify } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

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
    if (submittingRef.current) return;

    const emailErr = validateEmail(email);
    const pwdErr = !password ? 'Password is required.' : null;
    if (emailErr || pwdErr) {
      setFieldErrors({
        email: emailErr ?? undefined,
        password: pwdErr ?? undefined,
      });
      return;
    }

    setFieldErrors({});
    setError('');
    setLoading(true);
    submittingRef.current = true;
    try {
      const res = await apiRequest<{ user: User; csrfToken: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password, rememberMe }),
        },
      );
      setSessionUser(res.user, res.csrfToken);
      notify(`Welcome back, ${res.user.fullName}.`, 'success');
      const nextPath = getSafeNextPath();
      if (nextPath) {
        navigate(nextPath);
      } else {
        navigate(
          res.user.role === 'admin' || res.user.role === 'staff'
            ? '/admin'
            : '/account',
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const nameErr = validateFullName(bootName);
    const emailErr = validateEmail(bootEmail);
    const pwdErr = validatePasswordForRegistration(bootPassword);
    if (nameErr || emailErr || pwdErr) {
      setError(nameErr || emailErr || pwdErr || 'Please check administrator details.');
      return;
    }

    setError('');
    setLoading(true);
    submittingRef.current = true;
    try {
      const res = await apiRequest<{ user: User; csrfToken: string }>(
        '/api/auth/admin-bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: bootName.trim(),
            email: bootEmail.trim(),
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
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-5 sm:px-6 py-16">
      <div className="rounded-3xl border border-[#E5E0D8] p-8 sm:p-9 bg-white shadow-xs">
        <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
          Client Access
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium text-[#141311]">
          Sign In to NOVA
        </h1>
        <p className="mt-2 text-xs text-[#6E6961] leading-relaxed">
          Access your saved orders, delivery addresses, and curated wishlist.
        </p>

        {error && (
          <Alert tone="error" className="mt-5">
            {error}
          </Alert>
        )}

        <form onSubmit={(e) => void handleLogin(e)} noValidate className="mt-6 space-y-4">
          <TextField
            id="login-email"
            label="Email Address"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
            }}
            error={fieldErrors.email}
            placeholder="claire@example.com"
          />

          <PasswordField
            id="login-password"
            label="Password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
            }}
            error={fieldErrors.password}
          />

          <div className="flex items-center justify-between gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#5C574F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#141311]"
              />
              Keep me signed in (30 days)
            </label>
            <a
              href="/forgot-password"
              onClick={(e) => {
                e.preventDefault();
                navigate('/forgot-password');
              }}
              className="text-xs text-[#6E6961] hover:text-[#141311] underline underline-offset-4"
            >
              Forgot password?
            </a>
          </div>

          <Button type="submit" fullWidth size="lg" loading={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#E5E0D8] flex items-center justify-between text-xs">
          <span className="text-[#6E6961]">New to NOVA?</span>
          <a
            href="/register"
            onClick={(e) => {
              e.preventDefault();
              navigate('/register');
            }}
            className="text-[#141311] font-medium underline underline-offset-4"
          >
            Create Account
          </a>
        </div>

        {/* Sample Customer Quick-Fill for Verification */}
        <div className="mt-6 pt-5 border-t border-[#E5E0D8] text-xs text-[#6E6961] space-y-2.5">
          <p className="font-medium text-[#141311]">Sample Customer Preview</p>
          <p>Explore saved orders and addresses with the seeded demo client.</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmail('claire.dubois@example.com');
              setPassword('NovaDemo2026!');
              setFieldErrors({});
              setError('');
            }}
          >
            Fill Demo Customer Credentials
          </Button>
        </div>

        {/* First-Run Admin Claim Form */}
        {!adminExists && (
          <div className="mt-6 pt-5 border-t border-[#E5E0D8]">
            {!showBootstrap ? (
              <div className="space-y-2.5 text-xs">
                <p className="font-medium text-[#141311]">
                  First-Run Store Setup
                </p>
                <p className="text-[#6E6961]">
                  No administrator account has been claimed yet. Claim the
                  initial administrator seat to manage inventory and orders.
                </p>
                <Button size="sm" onClick={() => setShowBootstrap(true)}>
                  Claim Initial Administrator
                </Button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleBootstrapAdmin(e)}
                className="space-y-3 rounded-2xl bg-[#F2EFEA] p-4 border border-[#E5E0D8]"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-[#141311]">
                  Claim Administrator Account
                </p>
                <TextField
                  label="Administrator Full Name"
                  required
                  value={bootName}
                  onChange={(e) => setBootName(e.target.value)}
                />
                <TextField
                  label="Admin Email"
                  type="email"
                  required
                  value={bootEmail}
                  onChange={(e) => setBootEmail(e.target.value)}
                />
                <PasswordField
                  label="Password"
                  required
                  hint="8+ chars with uppercase, lowercase, and number"
                  value={bootPassword}
                  onChange={(e) => setBootPassword(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button type="submit" size="sm" loading={loading} className="flex-1">
                    Create Admin
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowBootstrap(false)}
                  >
                    Cancel
                  </Button>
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
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const validateAll = () => {
    const errors: Record<string, string> = {};
    const nameErr = validateFullName(fullName);
    if (nameErr) errors.fullName = nameErr;
    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;
    const pwdErr = validatePasswordForRegistration(password);
    if (pwdErr) errors.password = pwdErr;
    const confirmErr = validatePasswordConfirmation(password, confirmPassword);
    if (confirmErr) errors.confirmPassword = confirmErr;
    if (!acceptTerms) {
      errors.acceptTerms = 'Please accept the Terms of Service and Privacy Policy.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError('');
    if (!validateAll()) return;

    setLoading(true);
    submittingRef.current = true;
    try {
      const res = await apiRequest<{
        user: User;
        csrfToken: string;
        devVerificationUrl?: string;
        devVerificationToken?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          confirmPassword,
          acceptTerms,
        }),
      });
      setSessionUser(res.user, res.csrfToken);
      if (res.devVerificationUrl) {
        sessionStorage.setItem('nova_dev_verification_url', res.devVerificationUrl);
      }
      notify(
        'Account created. Please verify your email address from your account page.',
        'success',
      );
      navigate('/account');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to create account.',
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-5 sm:px-6 py-16">
      <div className="rounded-3xl border border-[#E5E0D8] p-8 sm:p-9 bg-white shadow-xs">
        <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
          Membership
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium text-[#141311]">
          Create Account
        </h1>
        <p className="mt-2 text-xs text-[#6E6961] leading-relaxed">
          Register for order tracking, saved addresses, and private wardrobe previews.
        </p>

        {error && (
          <Alert tone="error" className="mt-5">
            {error}
          </Alert>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-6 space-y-4">
          <TextField
            id="reg-name"
            label="Full Name"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            error={fieldErrors.fullName}
            placeholder="Claire Dubois"
          />

          <TextField
            id="reg-email"
            label="Email Address"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            placeholder="claire@example.com"
          />

          <TextField
            id="reg-phone"
            label="Phone (Optional)"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+1 (212) 555-0199"
          />

          <PasswordField
            id="reg-password"
            label="Password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />

          <PasswordStrengthChecklist password={password} />

          <PasswordField
            id="reg-confirm-password"
            label="Confirm Password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={fieldErrors.confirmPassword}
          />

          <div className="pt-1">
            <label className="flex items-start gap-2.5 text-xs text-[#5C574F] cursor-pointer">
              <input
                id="reg-accept-terms"
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => {
                  setAcceptTerms(e.target.checked);
                  if (fieldErrors.acceptTerms) {
                    setFieldErrors((p) => {
                      const next = { ...p };
                      delete next.acceptTerms;
                      return next;
                    });
                  }
                }}
                className="mt-0.5 w-3.5 h-3.5 accent-[#141311]"
              />
              <span>
                I accept the NOVA{' '}
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="underline underline-offset-2 text-[#141311] cursor-pointer"
                >
                  Terms of Service & Privacy Policy
                </button>
                .
              </span>
            </label>
            {fieldErrors.acceptTerms && (
              <p role="alert" className="mt-1 text-xs text-rose-700">
                {fieldErrors.acceptTerms}
              </p>
            )}
          </div>

          <Button type="submit" fullWidth size="lg" loading={loading}>
            {loading ? 'Creating account...' : 'Create Account'}
          </Button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#E5E0D8] flex items-center justify-between text-xs text-[#6E6961]">
          <span>Already registered?</span>
          <a
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              navigate('/login');
            }}
            className="text-[#141311] font-medium underline underline-offset-4"
          >
            Sign In
          </a>
        </div>
      </div>

      <Modal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        title="Terms of Service & Privacy"
        subtitle="NOVA Client Services"
      >
        <div className="space-y-3 text-xs text-[#5C574F] leading-relaxed">
          <p>
            Your NOVA account credentials are protected with salted scrypt password
            hashing and encrypted HttpOnly server sessions. We collect only your
            contact details, saved delivery addresses, and order history to fulfill
            purchases and provide client care.
          </p>
          <p>
            Checkout currently operates in TEST-MODE simulation. No live payment
            card data is stored or processed.
          </p>
          <div className="pt-3 flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                setAcceptTerms(true);
                setTermsOpen(false);
              }}
            >
              Accept & Close
            </Button>
          </div>
        </div>
      </Modal>
    </main>
  );
}

export function ForgotPasswordPage() {
  const { navigate } = useStore();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [devResetUrl, setDevResetUrl] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateEmail(email);
    if (err) {
      setFieldError(err);
      return;
    }
    setFieldError(null);
    setError('');
    setMessage('');
    setDevResetUrl('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        devResetToken?: string;
        devResetUrl?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setMessage(res.message);
      if (res.devResetUrl) {
        setDevResetUrl(res.devResetUrl);
      } else if (res.devResetToken) {
        setDevResetUrl(`/reset-password?token=${encodeURIComponent(res.devResetToken)}`);
      }
    } catch (errRes) {
      setError(errRes instanceof ApiError ? errRes.message : 'Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-5 sm:px-6 py-16">
      <div className="rounded-3xl border border-[#E5E0D8] p-8 sm:p-9 bg-white space-y-5 shadow-xs">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            Account Recovery
          </p>
          <h1 className="mt-2 font-display text-3xl font-medium text-[#141311]">
            Forgot Password
          </h1>
          <p className="mt-2 text-xs text-[#6E6961] leading-relaxed">
            Enter your account email and we will send a single-use password reset link
            valid for 20 minutes.
          </p>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        {message && (
          <Alert tone="success" title="Check Your Inbox">
            <p>{message}</p>
            {devResetUrl && (
              <div className="mt-3 pt-3 border-t border-emerald-200 space-y-2">
                <p className="text-[11px] text-[#5C574F]">
                  Development preview mode is active without external SMTP:
                </p>
                <Button
                  size="sm"
                  onClick={() => {
                    try {
                      const u = new URL(devResetUrl, window.location.origin);
                      navigate(u.pathname + u.search);
                    } catch {
                      navigate(devResetUrl);
                    }
                  }}
                >
                  Open Password Reset Link
                </Button>
              </div>
            )}
          </Alert>
        )}

        <form onSubmit={(e) => void handleRequestReset(e)} noValidate className="space-y-4">
          <TextField
            id="fp-email"
            label="Account Email Address"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldError) setFieldError(null);
            }}
            error={fieldError}
            placeholder="claire@example.com"
          />
          <Button type="submit" fullWidth size="lg" loading={loading}>
            {loading ? 'Sending...' : 'Send Reset Instructions'}
          </Button>
        </form>

        <div className="pt-4 border-t border-[#E5E0D8] flex items-center justify-between text-xs">
          <a
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              navigate('/login');
            }}
            className="text-[#141311] underline underline-offset-4"
          >
            Back to Sign In
          </a>
          <a
            href="/register"
            onClick={(e) => {
              e.preventDefault();
              navigate('/register');
            }}
            className="text-[#6E6961] hover:text-[#141311]"
          >
            Create Account
          </a>
        </div>
      </div>
    </main>
  );
}

export function ResetPasswordPage() {
  const { navigate, notify, setSessionUser } = useStore();
  const [token] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('token')?.trim() || '';
  });
  const [checking, setChecking] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [invalidReason, setInvalidReason] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) {
      setChecking(false);
      setTokenValid(false);
      setInvalidReason('No password reset token was provided.');
      return;
    }
    apiRequest<{ valid: boolean; reason?: string }>(
      `/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`,
    )
      .then((res) => {
        setTokenValid(res.valid);
        setInvalidReason(res.reason || 'This reset link is invalid or expired.');
      })
      .catch(() => {
        setTokenValid(false);
        setInvalidReason('Unable to validate reset link.');
      })
      .finally(() => setChecking(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pwdErr = validatePasswordForRegistration(newPassword);
    const confirmErr = validatePasswordConfirmation(newPassword, confirmPassword);
    if (pwdErr || confirmErr) {
      setFieldErrors({
        newPassword: pwdErr ?? undefined,
        confirmPassword: confirmErr ?? undefined,
      });
      return;
    }

    setFieldErrors({});
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword, confirmPassword }),
      });
      setSessionUser(null, null);
      notify(res.message, 'success');
      navigate('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-5 sm:px-6 py-16">
      <div className="rounded-3xl border border-[#E5E0D8] p-8 sm:p-9 bg-white space-y-5 shadow-xs">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            Account Security
          </p>
          <h1 className="mt-2 font-display text-3xl font-medium text-[#141311]">
            Set New Password
          </h1>
        </div>

        {checking ? (
          <p className="text-xs text-[#6E6961] py-4">Validating reset link...</p>
        ) : !tokenValid ? (
          <div className="space-y-4">
            <Alert tone="error" title="Reset Link Unavailable">
              {invalidReason}
            </Alert>
            <Button fullWidth onClick={() => navigate('/forgot-password')}>
              Request New Reset Link
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}

            <PasswordField
              id="rp-new-password"
              label="New Password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              error={fieldErrors.newPassword}
            />

            <PasswordStrengthChecklist password={newPassword} />

            <PasswordField
              id="rp-confirm-password"
              label="Confirm New Password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              error={fieldErrors.confirmPassword}
            />

            <Button type="submit" fullWidth size="lg" loading={loading}>
              {loading ? 'Updating Password...' : 'Update Password'}
            </Button>
          </form>
        )}

        <div className="pt-4 border-t border-[#E5E0D8] text-xs">
          <a
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              navigate('/login');
            }}
            className="text-[#6E6961] hover:text-[#141311] underline underline-offset-4"
          >
            Return to Sign In
          </a>
        </div>
      </div>
    </main>
  );
}

export function VerifyEmailPage() {
  const { navigate, user, refreshAuth } = useStore();
  const [status, setStatus] = useState<'verifying' | 'verified' | 'error'>('verifying');
  const [message, setMessage] = useState('Verifying your email address...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token')?.trim() || '';
    if (!token) {
      setStatus('error');
      setMessage('Verification token is missing from this link.');
      return;
    }

    apiRequest<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        setStatus('verified');
        setMessage(res.message);
        await refreshAuth();
      })
      .catch((err) => {
        setStatus('error');
        setMessage(
          err instanceof ApiError
            ? err.message
            : 'Verification link is invalid or expired.',
        );
      });
  }, [refreshAuth]);

  return (
    <main className="max-w-md mx-auto px-5 sm:px-6 py-16">
      <div className="rounded-3xl border border-[#E5E0D8] p-8 sm:p-9 bg-white space-y-5 shadow-xs">
        <div>
          <p className="text-xs tracking-[0.18em] uppercase text-[#6E6961]">
            Email Verification
          </p>
          <h1 className="mt-2 font-display text-3xl font-medium text-[#141311]">
            {status === 'verified'
              ? 'Email Confirmed'
              : status === 'error'
                ? 'Verification Failed'
                : 'Confirming Email'}
          </h1>
        </div>

        {status === 'verifying' && <Alert tone="info">{message}</Alert>}
        {status === 'verified' && <Alert tone="success">{message}</Alert>}
        {status === 'error' && <Alert tone="error">{message}</Alert>}

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            fullWidth
            onClick={() => navigate(user ? '/account' : '/login')}
          >
            {user ? 'Go to Account' : 'Sign In'}
          </Button>
          <Button variant="secondary" fullWidth onClick={() => navigate('/shop')}>
            Browse Catalogue
          </Button>
        </div>
      </div>
    </main>
  );
}
