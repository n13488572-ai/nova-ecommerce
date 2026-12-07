import crypto from 'node:crypto';
import type { PaymentOutcome } from './domain.ts';

export interface PaymentRequest {
  orderNumber: string;
  amountCents: number;
  currency: string;
  simulatedOutcome: PaymentOutcome;
  paymentMethodLabel?: string;
}

export interface PaymentResult {
  provider: string;
  mode: 'TEST_MODE';
  transactionRef: string;
  outcome: PaymentOutcome;
  paymentStatus: 'paid' | 'failed' | 'pending';
  orderStatus: 'processing' | 'pending' | 'cancelled';
  statusMessage: string;
}

export interface PaymentGateway {
  readonly mode: 'TEST_MODE';
  processPayment(request: PaymentRequest): PaymentResult;
}

/**
 * Modular TEST-MODE payment service.
 * Simulates approved, declined, and pending authorizations without
 * ever collecting or storing real card numbers or billing credentials.
 */
export class TestModePaymentService implements PaymentGateway {
  public readonly mode = 'TEST_MODE' as const;

  public processPayment(request: PaymentRequest): PaymentResult {
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const transactionRef = `NOVA-TEST-${Date.now().toString(36).toUpperCase()}-${suffix}`;

    if (request.amountCents <= 0) {
      return {
        provider: 'nova-test-gateway',
        mode: this.mode,
        transactionRef,
        outcome: 'declined',
        paymentStatus: 'failed',
        orderStatus: 'cancelled',
        statusMessage: 'TEST-MODE: Order total must be greater than zero.',
      };
    }

    switch (request.simulatedOutcome) {
      case 'approved':
        return {
          provider: 'nova-test-gateway',
          mode: this.mode,
          transactionRef,
          outcome: 'approved',
          paymentStatus: 'paid',
          orderStatus: 'processing',
          statusMessage:
            'TEST-MODE: Simulated payment authorized and captured cleanly. No real charge was made.',
        };
      case 'pending':
        return {
          provider: 'nova-test-gateway',
          mode: this.mode,
          transactionRef,
          outcome: 'pending',
          paymentStatus: 'pending',
          orderStatus: 'pending',
          statusMessage:
            'TEST-MODE: Simulated 3DS / bank verification is pending confirmation.',
        };
      case 'declined':
      default:
        return {
          provider: 'nova-test-gateway',
          mode: this.mode,
          transactionRef,
          outcome: 'declined',
          paymentStatus: 'failed',
          orderStatus: 'cancelled',
          statusMessage:
            'TEST-MODE: Simulated issuer decline. Order was not placed and stock was not deducted.',
        };
    }
  }
}

export const paymentService = new TestModePaymentService();
