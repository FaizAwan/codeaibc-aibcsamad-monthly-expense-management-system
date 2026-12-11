"""Database models for SpendWise."""
from datetime import datetime, date, timedelta
import secrets
from werkzeug.security import generate_password_hash, check_password_hash
from flask import current_app
from .extensions import db


class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(190), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="user")
    currency = db.Column(db.String(3), nullable=False, default="USD")
    monthly_income = db.Column(db.Numeric(12, 2), nullable=False, default=0)
    monthly_budget = db.Column(db.Numeric(12, 2), nullable=False, default=0)
    reset_token = db.Column(db.String(128), nullable=True)
    reset_expires = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    last_login = db.Column(db.DateTime, nullable=True)

    categories = db.relationship("Category", backref="user", cascade="all, delete-orphan")
    transactions = db.relationship("Transaction", backref="user", cascade="all, delete-orphan")
    budgets = db.relationship("Budget", backref="user", cascade="all, delete-orphan")
    goals = db.relationship("SavingsGoal", backref="user", cascade="all, delete-orphan")

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def make_reset_token(self):
        self.reset_token = secrets.token_urlsafe(32)
        self.reset_expires = datetime.utcnow() + timedelta(
            minutes=current_app.config["RESET_TOKEN_MINUTES"]
        )
        return self.reset_token

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "role": self.role,
            "currency": self.currency,
            "monthly_income": float(self.monthly_income or 0),
            "monthly_budget": float(self.monthly_budget or 0),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Category(db.Model):
    __tablename__ = "categories"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    name = db.Column(db.String(80), nullable=False)
    color = db.Column(db.String(12), nullable=False, default="#8b5cf6")
    __table_args__ = (db.UniqueConstraint("user_id", "name", name="uq_user_category"),)

    def to_dict(self):
        return {"id": self.id, "name": self.name, "color": self.color}


class Transaction(db.Model):
    __tablename__ = "transactions"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    type = db.Column(db.String(10), nullable=False, default="expense")  # expense | income
    title = db.Column(db.String(150), nullable=False)
    amount = db.Column(db.Numeric(12, 2), nullable=False)
    category = db.Column(db.String(80), nullable=False, default="Other Expenses")
    payment_method = db.Column(db.String(40), nullable=False, default="Cash")
    currency = db.Column(db.String(3), nullable=False, default="USD")
    tx_date = db.Column(db.Date, nullable=False, index=True, default=date.today)
    description = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "type": self.type,
            "title": self.title,
            "amount": float(self.amount),
            "category": self.category,
            "payment_method": self.payment_method,
            "currency": self.currency,
            "date": self.tx_date.isoformat(),
            "description": self.description or "",
        }


class Budget(db.Model):
    __tablename__ = "budgets"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    category = db.Column(db.String(80), nullable=False)  # "__total__" for overall monthly
    limit_amount = db.Column(db.Numeric(12, 2), nullable=False)
    __table_args__ = (db.UniqueConstraint("user_id", "category", name="uq_user_budget"),)

    def to_dict(self):
        return {"id": self.id, "category": self.category, "limit": float(self.limit_amount)}


class SavingsGoal(db.Model):
    __tablename__ = "savings_goals"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    name = db.Column(db.String(120), nullable=False)
    target_amount = db.Column(db.Numeric(12, 2), nullable=False)
    saved_amount = db.Column(db.Numeric(12, 2), nullable=False, default=0)
    target_date = db.Column(db.Date, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    def to_dict(self):
        target = float(self.target_amount)
        saved = float(self.saved_amount)
        return {
            "id": self.id,
            "name": self.name,
            "target": target,
            "saved": saved,
            "progress": round(min(100, saved / target * 100), 1) if target else 0,
            "target_date": self.target_date.isoformat() if self.target_date else None,
            "completed": saved >= target and target > 0,
        }