"""Server-side input validation helpers."""
import re
from datetime import date

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CURRENCIES = {"USD", "EUR", "GBP", "INR", "JPY", "CAD", "AUD", "NGN", "BRL"}
PAYMENT_METHODS = {"Cash", "Credit Card", "Debit Card", "Bank Transfer", "Mobile Wallet", "Other"}


class ValidationError(ValueError):
    pass


def clean_str(value, field, max_len=150, required=True):
    value = (value or "").strip() if isinstance(value, str) else ""
    if required and not value:
        raise ValidationError(f"{field} is required")
    if len(value) > max_len:
        raise ValidationError(f"{field} must be at most {max_len} characters")
    return value


def clean_amount(value, field="Amount"):
    try:
        amount = round(float(value), 2)
    except (TypeError, ValueError):
        raise ValidationError(f"{field} must be a number")
    if amount <= 0:
        raise ValidationError(f"{field} must be greater than zero")
    if amount > 10_000_000:
        raise ValidationError(f"{field} is too large")
    return amount


def clean_date(value, field="Date", required=True):
    if not value:
        if required:
            raise ValidationError(f"{field} is required")
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise ValidationError(f"{field} must be a valid date (YYYY-MM-DD)")


def clean_email(value):
    value = clean_str(value, "Email", 190).lower()
    if not EMAIL_RE.match(value):
        raise ValidationError("Please enter a valid email address")
    return value


def clean_password(value):
    if not isinstance(value, str) or len(value) < 8:
        raise ValidationError("Password must be at least 8 characters")
    return value