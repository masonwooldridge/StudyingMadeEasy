"""Add a database-backed generation budget for the pilot.

Revision ID: 6b3bd7198842
Revises: f0b9d2aab532
"""
from alembic import op
import sqlalchemy as sa

revision = "6b3bd7198842"
down_revision = "f0b9d2aab532"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tutor_usage",
        sa.Column("utc_day", sa.Date(), primary_key=True),
        sa.Column("account_key", sa.Integer(), primary_key=True),
        sa.Column("requests", sa.Integer(), nullable=False),
        sa.CheckConstraint("requests >= 0", name="ck_tutor_usage_nonnegative"),
    )


def downgrade():
    op.drop_table("tutor_usage")
