"""Small, database-enforced study pilot cap. It stores counts, not tutor content."""
from datetime import UTC, datetime
import logging
import os

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from models.tutor_usage import TutorUsage

logger = logging.getLogger(__name__)


def limit_from_env(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        logger.warning("Invalid %s; using default", name)
        return default
    return max(0, value)


def reserve_generation(db: Session, user_id: int) -> bool:
    """Reserve one call before generation. Count failed calls conservatively."""
    site = limit_from_env("TUTOR_DAILY_SITE_LIMIT", 150)
    account = limit_from_env("TUTOR_DAILY_ACCOUNT_LIMIT", 20)
    if not site or not account or user_id <= 0:
        return False
    day = datetime.now(UTC).date()
    for account_key, limit in [(0, site), (user_id, account)]:
        statement = insert(TutorUsage).values(utc_day=day, account_key=account_key, requests=1)
        statement = statement.on_conflict_do_update(
            index_elements=[TutorUsage.utc_day, TutorUsage.account_key],
            set_={"requests": TutorUsage.requests + 1},
            where=TutorUsage.requests < limit,
        ).returning(TutorUsage.requests)
        if db.scalar(statement) is None:
            db.rollback()
            return False
    db.commit()
    return True
