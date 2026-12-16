"""Add a closed-by-default student access window and isolated sessions."""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}
    op.create_table(
        "quick_window",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("ends_at", sa.DateTime()),
        **options,
    )
    op.execute("INSERT INTO quick_window (id) VALUES (1)")
    op.create_table(
        "quick_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column(
            "student_id",
            sa.String(36),
            sa.ForeignKey("students.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("issued_at", sa.DateTime(), nullable=False),
        sa.Column("ip_address", sa.String(45), nullable=False),
        **options,
    )


def downgrade() -> None:
    op.drop_table("quick_sessions")
    op.drop_table("quick_window")
