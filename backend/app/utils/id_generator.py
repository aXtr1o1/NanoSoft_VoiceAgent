from sqlalchemy import text
from sqlalchemy.orm import Session


def generate_prefixed_id(db: Session, prefix: str, table_name: str, start: int = 1) -> str:
    """
    Generate atomic sequential human-readable IDs (e.g. ADM-0001, ORG-0001, AGT-0001)
    backed by a PostgreSQL SEQUENCE so concurrent requests never collide.
    """
    seq_name = f"seq_{table_name}_id"
    db.execute(text(f"CREATE SEQUENCE IF NOT EXISTS {seq_name} START WITH {int(start)} INCREMENT BY 1"))

    # Keep sequence synced above any existing rows on first use after reset/seed
    rows = db.execute(
        text(f"SELECT id FROM {table_name} WHERE id LIKE :pattern"),
        {"pattern": f"{prefix}-%"},
    ).fetchall()
    max_num = start - 1
    prefix_dash = f"{prefix}-"
    for (row_id,) in rows:
        if isinstance(row_id, str) and row_id.startswith(prefix_dash):
            suffix = row_id[len(prefix_dash):]
            if suffix.isdigit():
                max_num = max(max_num, int(suffix))

    if max_num >= start:
        db.execute(text(f"SELECT setval(:seq_name, GREATEST((SELECT last_value FROM {seq_name}), :max_num))"), {"seq_name": seq_name, "max_num": max_num})

    next_num = db.execute(text("SELECT nextval(:seq_name)"), {"seq_name": seq_name}).scalar_one()
    return f"{prefix}-{int(next_num):04d}"
