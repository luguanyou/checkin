"""Move existing teaching attachments into an ordered collection and add opt-in links."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}
    op.create_table(
        "teaching_shares",
        sa.Column(
            "class_id",
            sa.String(36),
            sa.ForeignKey("class_groups.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("token", sa.String(48), nullable=False, unique=True),
        **options,
    )
    op.create_table(
        "teaching_attachments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "content_id",
            sa.String(36),
            sa.ForeignKey("teaching_content.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("data", sa.LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), nullable=False),
        **options,
    )
    op.execute("""
        INSERT INTO teaching_attachments (id, content_id, position, name, data)
        SELECT id, id, 0, attachment_name, attachment FROM teaching_content
        WHERE attachment IS NOT NULL AND attachment_name IS NOT NULL
    """)
    op.drop_column("teaching_content", "attachment")
    op.drop_column("teaching_content", "attachment_name")


def downgrade() -> None:
    if op.get_bind().scalar(
        sa.text(
            "SELECT 1 FROM teaching_attachments GROUP BY content_id HAVING COUNT(*) > 1 LIMIT 1"
        )
    ):
        raise RuntimeError("存在多附件教学内容，请先备份并整理为单附件再回退。")
    op.add_column("teaching_content", sa.Column("attachment_name", sa.String(255)))
    op.add_column(
        "teaching_content",
        sa.Column("attachment", sa.LargeBinary().with_variant(MEDIUMBLOB(), "mysql")),
    )
    op.execute("""
        UPDATE teaching_content c JOIN teaching_attachments a ON c.id = a.content_id
        SET c.attachment_name = a.name, c.attachment = a.data
    """)
    op.drop_table("teaching_attachments")
    op.drop_table("teaching_shares")
