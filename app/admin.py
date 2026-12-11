"""Administrator routes with role-based protection."""
from flask import Blueprint, request, jsonify, g
from sqlalchemy import func
from .extensions import db
from .models import User, Transaction, Category
from .security import admin_required
from .validators import ValidationError, clean_str

admin_bp = Blueprint("admin", __name__)


@admin_bp.get("/stats")
@admin_required
def stats():
    total_users = User.query.count()
    total_tx = Transaction.query.count()
    expense_total = db.session.query(func.coalesce(func.sum(Transaction.amount), 0)).filter(
        Transaction.type == "expense").scalar()
    top = (db.session.query(Transaction.category, func.count(Transaction.id))
           .group_by(Transaction.category).order_by(func.count(Transaction.id).desc()).limit(5).all())
    return jsonify({
        "total_users": total_users,
        "total_transactions": total_tx,
        "total_expense_volume": round(float(expense_total), 2),
        "custom_categories": Category.query.count(),
        "top_categories": [{"category": c, "count": n} for c, n in top],
        "system": {"database": db.engine.name, "status": "healthy"},
    })


@admin_bp.get("/users")
@admin_required
def list_users():
    rows = User.query.order_by(User.created_at.desc()).all()
    out = []
    for u in rows:
        d = u.to_dict()
        d["transaction_count"] = Transaction.query.filter_by(user_id=u.id).count()
        d["last_login"] = u.last_login.isoformat() if u.last_login else None
        out.append(d)
    return jsonify(users=out)


@admin_bp.put("/users/<int:user_id>/role")
@admin_required
def set_role(user_id):
    if user_id == g.user.id:
        return jsonify(error="You cannot change your own role"), 400
    user = db.session.get(User, user_id)
    if not user:
        return jsonify(error="User not found"), 404
    role = (request.get_json(silent=True) or {}).get("role")
    if role not in ("user", "admin"):
        return jsonify(error="Role must be user or admin"), 400
    user.role = role
    db.session.commit()
    return jsonify(user=user.to_dict())


@admin_bp.delete("/users/<int:user_id>")
@admin_required
def delete_user(user_id):
    if user_id == g.user.id:
        return jsonify(error="You cannot delete your own account here"), 400
    user = db.session.get(User, user_id)
    if not user:
        return jsonify(error="User not found"), 404
    db.session.delete(user)
    db.session.commit()
    return jsonify(message="User and their records deleted")