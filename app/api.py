"""Main REST API: transactions, categories, budgets, goals, analytics, reports."""
import csv
import io
from datetime import date
from flask import Blueprint, request, jsonify, g, Response
from .extensions import db
from .models import Transaction, Category, Budget, SavingsGoal
from .security import login_required
from .validators import (
    ValidationError, clean_str, clean_amount, clean_date, PAYMENT_METHODS, CURRENCIES
)
from . import analytics

api_bp = Blueprint("api", __name__)


def _json():
    return request.get_json(silent=True) or {}


def _err(e):
    return jsonify(error=str(e)), 400


# ---------- Dashboard & analytics ----------

@api_bp.get("/dashboard")
@login_required
def dashboard():
    return jsonify(analytics.dashboard(g.user))


@api_bp.get("/analytics/charts")
@login_required
def charts():
    uid = g.user.id
    today = date.today()
    m_start, m_end = analytics.month_bounds(today.year, today.month)
    return jsonify({
        "monthly": analytics.monthly_series(uid, 6),
        "categories": analytics.category_breakdown(uid, m_start, m_end),
        "weekly": analytics.weekly_series(uid, 8),
        "budgets": analytics.budget_status(g.user),
    })


@api_bp.get("/insights")
@login_required
def insights():
    return jsonify(
        tips=analytics.insights(g.user),
        personality=analytics.spending_personality(g.user),
        health=analytics.health_score(g.user),
        anomalies=analytics.anomalies(g.user),
    )


@api_bp.get("/notifications")
@login_required
def notifications():
    items = []
    for b in analytics.budget_status(g.user):
        if b["status"] == "exceeded":
            items.append({"level": "danger", "text": f"Budget exceeded for {b['category']}."})
        elif b["status"] == "warning":
            items.append({"level": "warning", "text": f"{b['category']} budget is at {b['percent']}%."})
    for a in analytics.anomalies(g.user):
        items.append({"level": "warning", "text": a["text"]})
    for goal in SavingsGoal.query.filter_by(user_id=g.user.id).all():
        if goal.saved_amount >= goal.target_amount > 0:
            items.append({"level": "success", "text": f"Savings goal reached: {goal.name}!"})
    return jsonify(items=items)


# ---------- Transactions ----------

@api_bp.get("/transactions")
@login_required
def list_transactions():
    q = Transaction.query.filter_by(user_id=g.user.id)
    search = (request.args.get("q") or "").strip()
    if search:
        q = q.filter(Transaction.title.ilike(f"%{search}%"))
    if request.args.get("category"):
        q = q.filter_by(category=request.args["category"])
    if request.args.get("type") in ("expense", "income"):
        q = q.filter_by(type=request.args["type"])
    try:
        if request.args.get("start"):
            q = q.filter(Transaction.tx_date >= clean_date(request.args["start"], "Start date"))
        if request.args.get("end"):
            q = q.filter(Transaction.tx_date <= clean_date(request.args["end"], "End date"))
    except ValidationError as e:
        return _err(e)
    if request.args.get("min_amount"):
        q = q.filter(Transaction.amount >= float(request.args["min_amount"]))
    if request.args.get("max_amount"):
        q = q.filter(Transaction.amount <= float(request.args["max_amount"]))
    rows = q.order_by(Transaction.tx_date.desc(), Transaction.id.desc()).all()
    return jsonify(transactions=[t.to_dict() for t in rows])


def _parse_transaction(data, existing=None):
    tx_type = data.get("type", existing.type if existing else "expense")
    if tx_type not in ("expense", "income"):
        raise ValidationError("Type must be expense or income")
    title = clean_str(data.get("title", existing.title if existing else ""), "Title", 150)
    amount = clean_amount(data.get("amount"))
    category = clean_str(data.get("category", "Other Expenses"), "Category", 80)
    method = data.get("payment_method", "Cash")
    if method not in PAYMENT_METHODS:
        raise ValidationError("Unsupported payment method")
    currency = (data.get("currency") or g.user.currency).upper()
    if currency not in CURRENCIES:
        raise ValidationError("Unsupported currency")
    tx_date = clean_date(data.get("date"), "Date")
    description = (data.get("description") or "").strip()[:1000]
    return dict(type=tx_type, title=title, amount=amount, category=category,
                payment_method=method, currency=currency, tx_date=tx_date,
                description=description)


@api_bp.post("/transactions")
@login_required
def create_transaction():
    try:
        fields = _parse_transaction(_json())
    except ValidationError as e:
        return _err(e)
    tx = Transaction(user_id=g.user.id, **fields)
    db.session.add(tx)
    db.session.commit()
    return jsonify(transaction=tx.to_dict()), 201


@api_bp.put("/transactions/<int:tx_id>")
@login_required
def update_transaction(tx_id):
    tx = Transaction.query.filter_by(id=tx_id, user_id=g.user.id).first_or_404()
    try:
        fields = _parse_transaction(_json(), existing=tx)
    except ValidationError as e:
        return _err(e)
    for k, v in fields.items():
        setattr(tx, k, v)
    db.session.commit()
    return jsonify(transaction=tx.to_dict())


@api_bp.delete("/transactions/<int:tx_id>")
@login_required
def delete_transaction(tx_id):
    tx = Transaction.query.filter_by(id=tx_id, user_id=g.user.id).first_or_404()
    db.session.delete(tx)
    db.session.commit()
    return jsonify(message="Transaction deleted")


# ---------- Categories ----------

@api_bp.get("/categories")
@login_required
def list_categories():
    rows = Category.query.filter_by(user_id=g.user.id).order_by(Category.name).all()
    return jsonify(categories=[c.to_dict() for c in rows])


@api_bp.post("/categories")
@login_required
def create_category():
    data = _json()
    try:
        name = clean_str(data.get("name"), "Category name", 80)
    except ValidationError as e:
        return _err(e)
    color = data.get("color") or "#8b5cf6"
    if Category.query.filter_by(user_id=g.user.id, name=name).first():
        return jsonify(error="Category already exists"), 409
    cat = Category(user_id=g.user.id, name=name, color=color[:12])
    db.session.add(cat)
    db.session.commit()
    return jsonify(category=cat.to_dict()), 201


@api_bp.put("/categories/<int:cat_id>")
@login_required
def update_category(cat_id):
    cat = Category.query.filter_by(id=cat_id, user_id=g.user.id).first_or_404()
    data = _json()
    try:
        new_name = clean_str(data.get("name", cat.name), "Category name", 80)
    except ValidationError as e:
        return _err(e)
    old_name = cat.name
    if new_name != old_name and Category.query.filter_by(user_id=g.user.id, name=new_name).first():
        return jsonify(error="Category already exists"), 409
    cat.name = new_name
    cat.color = (data.get("color") or cat.color)[:12]
    # Keep existing transactions and budgets in sync with the renamed category.
    Transaction.query.filter_by(user_id=g.user.id, category=old_name).update({"category": new_name})
    Budget.query.filter_by(user_id=g.user.id, category=old_name).update({"category": new_name})
    db.session.commit()
    return jsonify(category=cat.to_dict())


@api_bp.delete("/categories/<int:cat_id>")
@login_required
def delete_category(cat_id):
    cat = Category.query.filter_by(id=cat_id, user_id=g.user.id).first_or_404()
    fallback = "Other Expenses"
    Transaction.query.filter_by(user_id=g.user.id, category=cat.name).update({"category": fallback})
    Budget.query.filter_by(user_id=g.user.id, category=cat.name).delete()
    db.session.delete(cat)
    db.session.commit()
    return jsonify(message="Category deleted; its records moved to Other Expenses")


# ---------- Budgets ----------

@api_bp.get("/budgets")
@login_required
def list_budgets():
    return jsonify(budgets=analytics.budget_status(g.user))


@api_bp.put("/budgets")
@login_required
def upsert_budget():
    data = _json()
    try:
        category = clean_str(data.get("category"), "Category", 80)
        limit = clean_amount(data.get("limit"), "Budget limit")
    except ValidationError as e:
        return _err(e)
    b = Budget.query.filter_by(user_id=g.user.id, category=category).first()
    if not b:
        b = Budget(user_id=g.user.id, category=category)
        db.session.add(b)
    b.limit_amount = limit
    if category == "__total__":
        g.user.monthly_budget = limit
    db.session.commit()
    return jsonify(message="Budget saved")


@api_bp.delete("/budgets/<int:budget_id>")
@login_required
def delete_budget(budget_id):
    b = Budget.query.filter_by(id=budget_id, user_id=g.user.id).first_or_404()
    db.session.delete(b)
    db.session.commit()
    return jsonify(message="Budget removed")


# ---------- Savings goals ----------

@api_bp.get("/goals")
@login_required
def list_goals():
    rows = SavingsGoal.query.filter_by(user_id=g.user.id).order_by(SavingsGoal.created_at).all()
    return jsonify(goals=[r.to_dict() for r in rows])


@api_bp.post("/goals")
@login_required
def create_goal():
    data = _json()
    try:
        name = clean_str(data.get("name"), "Goal name", 120)
        target = clean_amount(data.get("target"), "Target amount")
        target_date = clean_date(data.get("target_date"), "Target date", required=False)
        saved = float(data.get("saved") or 0)
    except (ValidationError, ValueError, TypeError) as e:
        return jsonify(error=str(e) or "Invalid saved amount"), 400
    goal = SavingsGoal(user_id=g.user.id, name=name, target_amount=target,
                       saved_amount=max(0, saved), target_date=target_date)
    db.session.add(goal)
    db.session.commit()
    return jsonify(goal=goal.to_dict()), 201


@api_bp.put("/goals/<int:goal_id>")
@login_required
def update_goal(goal_id):
    goal = SavingsGoal.query.filter_by(id=goal_id, user_id=g.user.id).first_or_404()
    data = _json()
    try:
        if "name" in data:
            goal.name = clean_str(data["name"], "Goal name", 120)
        if "target" in data:
            goal.target_amount = clean_amount(data["target"], "Target amount")
        if "saved" in data:
            saved = float(data["saved"])
            if saved < 0:
                raise ValidationError("Saved amount cannot be negative")
            goal.saved_amount = round(saved, 2)
        if "target_date" in data:
            goal.target_date = clean_date(data["target_date"], "Target date", required=False)
    except (ValidationError, ValueError, TypeError) as e:
        return _err(e)
    db.session.commit()
    return jsonify(goal=goal.to_dict())


@api_bp.delete("/goals/<int:goal_id>")
@login_required
def delete_goal(goal_id):
    goal = SavingsGoal.query.filter_by(id=goal_id, user_id=g.user.id).first_or_404()
    db.session.delete(goal)
    db.session.commit()
    return jsonify(message="Goal deleted")


# ---------- Reports & export ----------

@api_bp.get("/reports")
@login_required
def report():
    try:
        start = clean_date(request.args.get("start"), "Start date")
        end = clean_date(request.args.get("end"), "End date")
    except ValidationError as e:
        return _err(e)
    if end < start:
        return jsonify(error="End date must be after start date"), 400
    uid = g.user.id
    from .models import Transaction as T
    income = sum(float(t.amount) for t in T.query.filter(
        T.user_id == uid, T.type == "income", T.tx_date >= start, T.tx_date <= end).all())
    expense_rows = T.query.filter(
        T.user_id == uid, T.type == "expense", T.tx_date >= start, T.tx_date <= end).all()
    expense = sum(float(t.amount) for t in expense_rows)
    return jsonify({
        "income": round(income, 2),
        "expense": round(expense, 2),
        "net": round(income - expense, 2),
        "categories": analytics.category_breakdown(uid, start, end),
        "daily": analytics.daily_breakdown(uid, start, end),
    })


@api_bp.get("/export/csv")
@login_required
def export_csv():
    rows = Transaction.query.filter_by(user_id=g.user.id).order_by(Transaction.tx_date).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["date", "type", "title", "amount", "currency", "category", "payment_method", "description"])
    for t in rows:
        writer.writerow([t.tx_date.isoformat(), t.type, t.title, float(t.amount), t.currency,
                         t.category, t.payment_method, t.description or ""])
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=spendwise-export.csv"})