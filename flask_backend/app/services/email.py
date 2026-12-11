from __future__ import annotations

import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from flask import current_app

logger = logging.getLogger("nova.mail")

# Non-production outbox for local verification & automated tests only.
_DEV_OUTBOX: list[dict[str, str]] = []


@dataclass
class EmailDeliveryResult:
    delivered: bool
    provider: str
    preview_url: str | None = None


def is_production_runtime() -> bool:
    return bool(
        not current_app.config.get("DEBUG", False)
        and not current_app.config.get("TESTING", False)
    )


def get_dev_outbox() -> list[dict[str, str]]:
    return list(_DEV_OUTBOX)


def clear_dev_outbox() -> None:
    _DEV_OUTBOX.clear()


def _send_via_smtp(recipient: str, subject: str, text_body: str, html_body: str) -> None:
    host = current_app.config.get("SMTP_HOST", "")
    port = int(current_app.config.get("SMTP_PORT", 587))
    user = current_app.config.get("SMTP_USER", "")
    password = current_app.config.get("SMTP_PASSWORD", "")
    use_tls = bool(current_app.config.get("SMTP_USE_TLS", True))
    sender = current_app.config.get("MAIL_FROM", "NOVA <no-reply@nova-atelier.com>")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = recipient
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(host, port, timeout=10) as client:
        if use_tls:
            client.starttls()
        if user and password:
            client.login(user, password)
        client.send_message(msg)


def send_transactional_email(
    recipient: str,
    subject: str,
    text_body: str,
    html_body: str,
    preview_url: str | None = None,
) -> EmailDeliveryResult:
    provider = str(current_app.config.get("MAIL_PROVIDER", "console")).lower()
    smtp_host = str(current_app.config.get("SMTP_HOST", "")).strip()

    if provider == "smtp" and smtp_host:
        try:
            _send_via_smtp(recipient, subject, text_body, html_body)
            return EmailDeliveryResult(delivered=True, provider="smtp", preview_url=None)
        except Exception as exc:  # pragma: no cover - external SMTP network error
            logger.error("SMTP delivery failed for %s: %s", recipient, type(exc).__name__)
            return EmailDeliveryResult(delivered=False, provider="smtp", preview_url=None)

    # Never expose tokenized links in production logs or API responses
    if is_production_runtime():
        logger.warning(
            "Transactional email '%s' queued in console mode without SMTP_HOST; configure SMTP for production delivery.",
            subject,
        )
        return EmailDeliveryResult(delivered=True, provider="console", preview_url=None)

    # Development / Testing fallback outbox (never populated in production)
    _DEV_OUTBOX.append(
        {
            "to": recipient,
            "subject": subject,
            "text": text_body,
            "actionUrl": preview_url or "",
        }
    )
    if len(_DEV_OUTBOX) > 50:
        del _DEV_OUTBOX[0 : len(_DEV_OUTBOX) - 50]

    logger.info("DEV EMAIL [%s] -> %s (%s)", subject, recipient, preview_url or "no-link")
    return EmailDeliveryResult(delivered=True, provider="dev-preview", preview_url=preview_url)


def send_password_reset_email(recipient: str, full_name: str, reset_url: str) -> EmailDeliveryResult:
    greeting = full_name or "Client"
    text_body = (
        f"Hello {greeting},\n\n"
        "We received a request to reset your NOVA account password.\n"
        f"Use the link below within 20 minutes to choose a new password:\n\n{reset_url}\n\n"
        "If you did not request this change, you may safely ignore this message.\n"
    )
    html_body = (
        f"<p>Hello {greeting},</p>"
        "<p>We received a request to reset your NOVA account password.</p>"
        f"<p><a href=\"{reset_url}\">Reset NOVA Password</a> (valid for 20 minutes)</p>"
        "<p>If you did not request this change, you may safely ignore this message.</p>"
    )
    return send_transactional_email(
        recipient=recipient,
        subject="NOVA — Password Reset Request",
        text_body=text_body,
        html_body=html_body,
        preview_url=reset_url,
    )


def send_verification_email(recipient: str, full_name: str, verify_url: str) -> EmailDeliveryResult:
    greeting = full_name or "Client"
    text_body = (
        f"Welcome to NOVA, {greeting}.\n\n"
        "Please confirm your email address using the link below within 24 hours:\n\n"
        f"{verify_url}\n\n"
        "Thank you,\nNOVA Client Services\n"
    )
    html_body = (
        f"<p>Welcome to NOVA, {greeting}.</p>"
        f"<p><a href=\"{verify_url}\">Verify Your Email Address</a> (valid for 24 hours)</p>"
        "<p>Thank you,<br/>NOVA Client Services</p>"
    )
    return send_transactional_email(
        recipient=recipient,
        subject="NOVA — Verify Your Email Address",
        text_body=text_body,
        html_body=html_body,
        preview_url=verify_url,
    )
