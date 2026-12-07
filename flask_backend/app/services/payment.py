import secrets
import time
from dataclasses import dataclass


@dataclass
class PaymentResult:
    provider: str
    mode: str
    transaction_ref: str
    outcome: str
    payment_status: str
    order_status: str
    status_message: str


class TestModePaymentService:
    """Modular TEST-MODE payment service. Never collects or stores real card data."""

    mode = "TEST_MODE"

    def process_payment(self, amount_cents: int, simulated_outcome: str) -> PaymentResult:
        tx_ref = f"NOVA-TEST-{int(time.time())}-{secrets.token_hex(4).upper()}"

        if amount_cents <= 0:
            return PaymentResult(
                provider="nova-test-gateway",
                mode=self.mode,
                transaction_ref=tx_ref,
                outcome="declined",
                payment_status="failed",
                order_status="cancelled",
                status_message="TEST-MODE: Order total must be greater than zero.",
            )

        if simulated_outcome == "approved":
            return PaymentResult(
                provider="nova-test-gateway",
                mode=self.mode,
                transaction_ref=tx_ref,
                outcome="approved",
                payment_status="paid",
                order_status="processing",
                status_message="TEST-MODE: Simulated payment authorized cleanly.",
            )
        if simulated_outcome == "pending":
            return PaymentResult(
                provider="nova-test-gateway",
                mode=self.mode,
                transaction_ref=tx_ref,
                outcome="pending",
                payment_status="pending",
                order_status="pending",
                status_message="TEST-MODE: Simulated bank verification pending.",
            )
        return PaymentResult(
            provider="nova-test-gateway",
            mode=self.mode,
            transaction_ref=tx_ref,
            outcome="declined",
            payment_status="failed",
            order_status="cancelled",
            status_message="TEST-MODE: Simulated issuer decline. Order was not placed.",
        )


payment_service = TestModePaymentService()
