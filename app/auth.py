"""Authentication routes: register, login, logout, profile, forgot/reset password."""
from datetime import datetime
from flask import Blueprint, request, jsonify, session, g, current_app
from .extensions import db
from .models import User, Category
from .security import login_required
from .validators import (
    ValidationError, clean_str, clean_email, clean_password, CURRENCIES
)
from config import Config

auth_bp = Blueprint("auth", __name__)


def _json():
    return request.get_json(silent=True) or {}


def _seed_categories(user):
    for name, color in Config.DEFAULT_CATEGORIES:
        db.session.add(Category(user_id=user.id, name=name, color=color))


@auth_bp.post("/register")
def register():
    data = _json()
    try:
        name = clean_str(data.get("name"), "Name", 120)
        email = clean_email(data.get("email"))
        password = clean_password(data.get("password"))
    except ValidationError as e:
        return jsonify(error=str(e)), 400
    if User.query.filter_by(email=email).first():
        return jsonify(error="An account with this email already exists"), 409
    user = User(name=name, email=email, role="user")
    user.set_password(password)
    db.session.add(user)
    db.session.flush()
    _seed_categories(user)
    db.session.commit()
    session.permanent = True
    session["user_id"] = user.id
    return jsonify(user=user.to_dict()), 201


@auth_bp.post("/login")
def login():
    data = _json()
    try:
        email = clean_email(data.get("email"))
        password = clean_str(data.get("password"), "Password", 200)
    except ValidationError as e:
        return jsonify(error=str(e)), 400
    user = User.query.filter_by(email=email).first()
    if not user or not user.check_password(password):
        return jsonify(error="Invalid email or password"), 401
    user.last_login = datetime.utcnow()
    db.session.commit()
    session.permanent = True
    session["user_id"] = user.id
    return jsonify(user=user.to_dict())


@auth_bp.post("/logout")
def logout():
    session.clear()
    return jsonify(message="Logged out")


@auth_bp.get("/me")
@login_required
def me():
    return jsonify(user=g.user.to_dict())


@auth_bp.put("/profile")
@login_required
def update_profile():
    data = _json()
    try:
        g.user.name = clean_str(data.get("name", g.user.name), "Name", 120)
        currency = (data.get("currency") or g.user.currency).upper()
        if currency not in CURRENCIES:
            return jsonify(error="Unsupported currency"), 400
        g.user.currency = currency
        income = float(data.get("monthly_income", g.user.monthly_income) or 0)
        budget = float(data.get("monthly_budget", g.user.monthly_budget) or 0)
        if income < 0 or budget < 0:
            return jsonify(error="Income and budget cannot be negative"), 400
        g.user.monthly_income = round(income, 2)
        g.user.monthly_budget = round(budget, 2)
        new_password = data.get("new_password")
        if new_password:
            if not g.user.check_password(data.get("current_password", "")):
                return jsonify(error="Current password is incorrect"), 400
            g.user.set_password(clean_password(new_password))
    except ValidationError as e:
        return jsonify(error=str(e)), 400
    except (TypeError, ValueError):
        return jsonify(error="Invalid numeric value"), 400
    db.session.commit()
    return jsonify(user=g.user.to_dict())


@auth_bp.post("/forgot")
def forgot():
    data = _json()
    try:
        email = clean_email(data.get("email"))
    except ValidationError as e:
        return jsonify(error=str(e)), 400
    user = User.query.filter_by(email=email).first()
    response = {"message": "If the email exists, a reset link has been generated."}
    if user:
        token = user.make_reset_token()
        db.session.commit()
        # In production, send this token by email. Only expose it in local debug mode.
        if current_app.debug:
            response["dev_reset_token"] = token
    return jsonify(response)


@auth_bp.post("/reset")
def reset():
    data = _json()
    try:
        password = clean_password(data.get("password"))
        token = clean_str(data.get("token"), "Reset token", 200)
    except ValidationError as e:
        return jsonify(error=str(e)), 400
    user = User.query.filter_by(reset_token=token).first()
    if not user or not user.reset_expires or user.reset_expires < datetime.utcnow():
        return jsonify(error="Reset link is invalid or expired"), 400
    user.set_password(password)
    user.reset_token = None
    user.reset_expires = None
    db.session.commit()
    return jsonify(message="Password updated. You can now log in.")