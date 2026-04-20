from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from config import DATABASE_URL

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,        # ← tests connection before using it
    pool_recycle=300,          # ← recycles connections every 5 minutes
    pool_size=5,               # ← keep 5 connections in pool
    max_overflow=10,           # ← allow 10 extra connections if needed
    connect_args={
        "connect_timeout": 10  # ← timeout after 10 seconds
    }
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()