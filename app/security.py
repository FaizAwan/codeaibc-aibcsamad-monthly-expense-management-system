"""Authentication decorators and helpers."""
from functools import wraps
from flask import session, jsonify, g
from .models import User
from .extensions import db


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        uid = session.get("user_id")
        if not uid:
            return jsonify(error="Please log in first"), 401
        user = db.session.get(User, uid)
        if not user:
            session.clear()
            return jsonify(error="Session expired"), 401
        g.user = user
        return view(*args, **kwargs)
    return wrapper


def admin_required(view):
    @wraps(view)
    @login_required
    def wrapper(*args, **kwargs):
        if g.user.role != "admin":
            return jsonify(error="Administrator access required"), 403
        return view(*args, **kwargs)
    return wrapper