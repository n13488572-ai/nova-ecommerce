export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PasswordRuleResult {
  minLength: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  maxLengthOk: boolean;
  score: number;
  label: 'Weak' | 'Fair' | 'Strong';
  valid: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordRuleResult {
  const minLength = password.length >= 8;
  const maxLengthOk = password.length <= 128;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);

  const checks = [minLength, hasLower, hasUpper, hasDigit];
  const passed = checks.filter(Boolean).length;
  const valid = minLength && maxLengthOk && hasLower && hasUpper && hasDigit;

  let label: 'Weak' | 'Fair' | 'Strong' = 'Weak';
  if (valid && password.length >= 10) {
    label = 'Strong';
  } else if (passed >= 3) {
    label = 'Fair';
  }

  return {
    minLength,
    hasLower,
    hasUpper,
    hasDigit,
    maxLengthOk,
    score: passed,
    label,
    valid,
  };
}

export function validateEmail(email: string): string | null {
  const cleaned = email.trim();
  if (!cleaned) {
    return 'Email address is required.';
  }
  if (cleaned.length > 255 || !EMAIL_REGEX.test(cleaned)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validateFullName(name: string): string | null {
  const cleaned = name.trim();
  if (!cleaned) {
    return 'Full name is required.';
  }
  if (cleaned.length < 2) {
    return 'Full name must be at least 2 characters.';
  }
  if (cleaned.length > 120) {
    return 'Full name must be 120 characters or fewer.';
  }
  return null;
}

export function validatePasswordForRegistration(password: string): string | null {
  if (!password) {
    return 'Password is required.';
  }
  const result = evaluatePasswordStrength(password);
  if (!result.minLength) {
    return 'Password must be at least 8 characters.';
  }
  if (!result.maxLengthOk) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!result.hasUpper || !result.hasLower || !result.hasDigit) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

export function validatePasswordConfirmation(
  password: string,
  confirmPassword: string,
): string | null {
  if (!confirmPassword) {
    return 'Please confirm your password.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export interface ShippingAddressInput {
  recipientName: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  phone?: string;
}

export function validateShippingAddress(
  addr: ShippingAddressInput,
): Partial<Record<keyof ShippingAddressInput, string>> {
  const errors: Partial<Record<keyof ShippingAddressInput, string>> = {};
  if (!addr.recipientName.trim() || addr.recipientName.trim().length < 2) {
    errors.recipientName = 'Recipient full name is required.';
  }
  if (!addr.line1.trim() || addr.line1.trim().length < 3) {
    errors.line1 = 'Street address is required.';
  }
  if (!addr.city.trim() || addr.city.trim().length < 2) {
    errors.city = 'City is required.';
  }
  if (!addr.postalCode.trim() || addr.postalCode.trim().length < 3) {
    errors.postalCode = 'Postal code is required.';
  }
  if (!addr.country.trim() || addr.country.trim().length < 2) {
    errors.country = 'Country is required.';
  }
  return errors;
}
