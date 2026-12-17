from datetime import date

from sqlalchemy import CheckConstraint, Date, Integer
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class TutorUsage(Base):
    __tablename__ = "tutor_usage"
    __table_args__ = (CheckConstraint("requests >= 0", name="ck_tutor_usage_nonnegative"),)

    # Account 0 denotes the site-wide bucket; real account IDs start at 1.
    utc_day: Mapped[date] = mapped_column(Date, primary_key=True)
    account_key: Mapped[int] = mapped_column(Integer, primary_key=True)
    requests: Mapped[int] = mapped_column(Integer, nullable=False)
