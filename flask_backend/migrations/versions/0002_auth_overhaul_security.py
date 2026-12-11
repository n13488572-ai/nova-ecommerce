"""NOVA authentication overhaul and shared rate-limiting tables

Revision ID: 0002_auth_overhaul_security
Revises: 0001_nova_initial
Create Date: 2026-12-07
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_auth_overhaul_security"
down_revision = "0001_nova_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("email_verified", sa.Integer(), server_default="0", nullable=False))
        batch_op.add_column(sa.Column("email_verified_at", sa.DateTime(), nullable=True))

    # Preserve existing customer and admin accounts without forcing unexpected lockouts
    op.execute("UPDATE users SET email_verified = 1, email_verified_at = CURRENT_TIMESTAMP WHERE email_verified = 0")

    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("remember_me", sa.Integer(), server_default="0", nullable=False))

    op.create_table(
        "email_verification_tokens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("idx_email_verif_user", "email_verification_tokens", ["user_id"])

    op.create_table(
        "auth_rate_limits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("bucket_key", sa.String(length=191), nullable=False, unique=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("window_started_at", sa.DateTime(), nullable=False),
        sa.Column("locked_until", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("auth_rate_limits")
    op.drop_index("idx_email_verif_user", table_name="email_verification_tokens")
    op.drop_table("email_verification_tokens")
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("remember_me")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("email_verified_at")
        batch_op.drop_column("email_verified")
