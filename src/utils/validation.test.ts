import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePasswordStrength,
  validateEmail,
  validateFullName,
  validatePasswordConfirmation,
  validatePasswordForRegistration,
  validateShippingAddress,
} from './validation.ts';

test('validateEmail accepts valid addresses and rejects malformed ones', () => {
  assert.equal(validateEmail('claire@nova-atelier.com'), null);
  assert.ok(validateEmail(''));
  assert.ok(validateEmail('not-an-email'));
  assert.ok(validateEmail('missing@tld'));
});

test('evaluatePasswordStrength enforces upper, lower, digit, and min length', () => {
  const weak = evaluatePasswordStrength('abc');
  assert.equal(weak.valid, false);
  assert.equal(weak.label, 'Weak');

  const missingUpper = evaluatePasswordStrength('lowercase12');
  assert.equal(missingUpper.valid, false);

  const strong = evaluatePasswordStrength('NovaAtelier2026');
  assert.equal(strong.valid, true);
  assert.equal(strong.label, 'Strong');
});

test('validatePasswordForRegistration and confirmation return clear messages', () => {
  assert.ok(validatePasswordForRegistration('short1A'));
  assert.ok(validatePasswordForRegistration('alllowercase12'));
  assert.equal(validatePasswordForRegistration('NovaClient2026'), null);

  assert.ok(validatePasswordConfirmation('NovaClient2026', ''));
  assert.ok(validatePasswordConfirmation('NovaClient2026', 'Mismatch123'));
  assert.equal(validatePasswordConfirmation('NovaClient2026', 'NovaClient2026'), null);
});

test('validateFullName and validateShippingAddress catch incomplete values', () => {
  assert.ok(validateFullName('A'));
  assert.equal(validateFullName('Claire Dubois'), null);

  const badAddr = validateShippingAddress({
    recipientName: '',
    line1: '12',
    city: '',
    postalCode: '',
    country: '',
  });
  assert.ok(badAddr.recipientName);
  assert.ok(badAddr.line1);
  assert.ok(badAddr.city);
  assert.ok(badAddr.postalCode);
  assert.ok(badAddr.country);

  const goodAddr = validateShippingAddress({
    recipientName: 'Claire Dubois',
    line1: '412 Mercer Street',
    city: 'New York',
    postalCode: '10013',
    country: 'United States',
  });
  assert.deepEqual(goodAddr, {});
});
