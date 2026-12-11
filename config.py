"""Application configuration loaded from environment variables."""
import os
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = os.path.abspath(os.path.dirname(__file__))


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-me")
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL", "sqlite:///" + os.path.join(BASE_DIR, "spendwise.db")
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    PERMANENT_SESSION_LIFETIME = 60 * 60 * 24 * 7  # 7 days
    RESET_TOKEN_MINUTES = 30
    DEFAULT_CATEGORIES = [
        ("Food & Groceries", "#22c55e"),
        ("Transportation", "#3b82f6"),
        ("Shopping", "#ec4899"),
        ("Education", "#8b5cf6"),
        ("Healthcare", "#14b8a6"),
        ("Entertainment", "#f59e0b"),
        ("Bills & Utilities", "#06b6d4"),
        ("Rent & Housing", "#6366f1"),
        ("Travel", "#f97316"),
        ("Personal Care", "#e879f9"),
        ("Other Expenses", "#94a3b8"),
    ]