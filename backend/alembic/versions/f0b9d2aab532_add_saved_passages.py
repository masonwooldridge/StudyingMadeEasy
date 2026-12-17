"""Add learner-selected passage bookmarks.

Revision ID: f0b9d2aab532
Revises: 157e85653b34
"""
from alembic import op
import sqlalchemy as sa

revision = "f0b9d2aab532"
down_revision = "157e85653b34"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "saved_passages",
        sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("chunk_id", sa.Integer(), sa.ForeignKey("document_chunks.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_saved_passages_chunk_id", "saved_passages", ["chunk_id"])


def downgrade():
    op.drop_table("saved_passages")
