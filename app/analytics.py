"""Analytics engine: all figures are computed from the user's real records."""
from datetime import date, timedelta
from collections import defaultdict
from .models import Transaction, Budget, SavingsGoal


def _expenses(user_id, start=None, end=None):
    q = Transaction.query.filter_by(user_id=user_id, type="expense")
    if start:
        q = q.filter(Transaction.tx_date >= start)
    if end:
        q = q.filter(Transaction.tx_date <= end)
    return q.all()


def _incomes(user_id, start=None, end=None):
    q = Transaction.query.filter_by(user_id=user_id, type="income")
    if start:
        q = q.filter(Transaction.tx_date >= start)
    if end:
        q = q.filter(Transaction.tx_date <= end)
    return q.all()


def _sum(rows):
    return round(sum(float(r.amount) for r in rows), 2)


def month_bounds(year, month):
    start = date(year, month, 1)
    end = (date(year + (month // 12), (month % 12) + 1, 1) - timedelta(days=1))
    return start, end


def previous_month(year, month):
    if month == 1:
        return year - 1, 12
    return year, month - 1


def dashboard(user):
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    m_start, m_end = month_bounds(today.year, today.month)
    y_start = date(today.year, 1, 1)

    month_exp = _expenses(user.id, m_start, m_end)
    month_inc = _incomes(user.id, m_start, m_end)
    total_month = _sum(month_exp)
    income_month = _sum(month_inc)
    days_elapsed = today.day
    by_cat = defaultdict(float)
    for t in month_exp:
        by_cat[t.category] += float(t.amount)
    top_cat = max(by_cat.items(), key=lambda x: x[1]) if by_cat else None

    budget_total = float(user.monthly_budget or 0)
    if not budget_total:
        b = Budget.query.filter_by(user_id=user.id, category="__total__").first()
        budget_total = float(b.limit_amount) if b else 0

    goals = SavingsGoal.query.filter_by(user_id=user.id).all()
    goal_target = sum(float(g.target_amount) for g in goals)
    goal_saved = sum(float(g.saved_amount) for g in goals)

    recent = (Transaction.query.filter_by(user_id=user.id)
              .order_by(Transaction.tx_date.desc(), Transaction.id.desc()).limit(8).all())

    return {
        "today": _sum([t for t in _expenses(user.id, today, today)]),
        "week": _sum(_expenses(user.id, week_start, today)),
        "month": total_month,
        "year": _sum(_expenses(user.id, y_start, today)),
        "income_month": income_month,
        "remaining_budget": round(budget_total - total_month, 2) if budget_total else None,
        "budget_total": budget_total,
        "avg_daily": round(total_month / days_elapsed, 2) if days_elapsed else 0,
        "top_category": {"name": top_cat[0], "amount": round(top_cat[1], 2)} if top_cat else None,
        "recent": [t.to_dict() for t in recent],
        "savings_rate": round((income_month - total_month) / income_month * 100, 1) if income_month else None,
        "savings_progress": {
            "target": round(goal_target, 2),
            "saved": round(goal_saved, 2),
            "percent": round(min(100, goal_saved / goal_target * 100), 1) if goal_target else 0,
        },
    }


def monthly_series(user_id, months=6):
    today = date.today()
    out = []
    y, m = today.year, today.month
    for _ in range(months):
        s, e = month_bounds(y, m)
        out.append({
            "label": s.strftime("%b %Y"),
            "expense": _sum(_expenses(user_id, s, e)),
            "income": _sum(_incomes(user_id, s, e)),
        })
        y, m = previous_month(y, m)
    return list(reversed(out))


def category_breakdown(user_id, start=None, end=None):
    rows = _expenses(user_id, start, end)
    totals = defaultdict(float)
    for t in rows:
        totals[t.category] += float(t.amount)
    grand = sum(totals.values()) or 1
    items = [
        {"category": k, "amount": round(v, 2), "percent": round(v / grand * 100, 1)}
        for k, v in sorted(totals.items(), key=lambda x: -x[1])
    ]
    return items


def weekly_series(user_id, weeks=8):
    today = date.today()
    start_this = today - timedelta(days=today.weekday())
    out = []
    for i in range(weeks - 1, -1, -1):
        ws = start_this - timedelta(weeks=i)
        we = ws + timedelta(days=6)
        out.append({"label": ws.strftime("%d %b"), "expense": _sum(_expenses(user_id, ws, we))})
    return out


def daily_breakdown(user_id, start, end):
    rows = _expenses(user_id, start, end)
    per_day = defaultdict(float)
    for t in rows:
        per_day[t.tx_date] += float(t.amount)
    days = []
    d = start
    while d <= end:
        days.append({"date": d.isoformat(), "amount": round(per_day.get(d, 0.0), 2)})
        d += timedelta(days=1)
    nonzero = [x for x in days if x["amount"] > 0]
    highest = max(nonzero, key=lambda x: x["amount"]) if nonzero else None
    lowest = min(nonzero, key=lambda x: x["amount"]) if nonzero else None
    return {"days": days, "highest": highest, "lowest": lowest}


def budget_status(user):
    today = date.today()
    m_start, m_end = month_bounds(today.year, today.month)
    cat_totals = defaultdict(float)
    for t in _expenses(user.id, m_start, m_end):
        cat_totals[t.category] += float(t.amount)
    total_spent = sum(cat_totals.values())
    out = []
    for b in Budget.query.filter_by(user_id=user.id).all():
        spent = total_spent if b.category == "__total__" else cat_totals.get(b.category, 0.0)
        limit = float(b.limit_amount)
        pct = round(spent / limit * 100, 1) if limit else 0
        status = "exceeded" if pct >= 100 else "warning" if pct >= 80 else "ok"
        out.append({
            "id": b.id,
            "category": b.category,
            "limit": limit,
            "spent": round(spent, 2),
            "remaining": round(limit - spent, 2),
            "percent": pct,
            "status": status,
        })
    return out


def insights(user):
    """Rule-based SpendWise AI: insights derived strictly from recorded data."""
    today = date.today()
    m_start, m_end = month_bounds(today.year, today.month)
    py, pm = previous_month(today.year, today.month)
    p_start, p_end = month_bounds(py, pm)

    cur = defaultdict(float)
    prev = defaultdict(float)
    for t in _expenses(user.id, m_start, m_end):
        cur[t.category] += float(t.amount)
    for t in _expenses(user.id, p_start, p_end):
        prev[t.category] += float(t.amount)

    tips = []
    total_cur = sum(cur.values())
    total_prev = sum(prev.values())

    if total_cur == 0:
        return [{"level": "info", "text": "Add a few expenses and SpendWise AI will start analysing your habits."}]

    for cat, amt in cur.items():
        p = prev.get(cat, 0)
        if p > 0 and amt > p * 1.2:
            inc = round((amt - p) / p * 100)
            tips.append({"level": "warning", "text": f"You spent {inc}% more on {cat} this month than last month."})
    for cat, amt in sorted(cur.items(), key=lambda x: -x[1])[:1]:
        share = round(amt / total_cur * 100)
        if share >= 35:
            tips.append({"level": "info", "text": f"{cat} makes up {share}% of your spending this month. Look there first for savings."})
    if total_prev and total_cur > total_prev * 1.1:
        tips.append({"level": "warning", "text": "Your total spending is higher than last month. Consider a weekly spending cap."})
    elif total_prev and total_cur < total_prev * 0.9:
        tips.append({"level": "success", "text": "Great job: your spending is lower than last month."})

    income = sum(float(t.amount) for t in _incomes(user.id, m_start, m_end))
    if income > 0:
        rate = (income - total_cur) / income * 100
        if rate < 10:
            tips.append({"level": "warning", "text": "You are saving less than 10% of your income this month. Try trimming discretionary spending."})
        else:
            tips.append({"level": "success", "text": f"You are saving about {round(rate)}% of your income this month. Keep it up."})
    else:
        tips.append({"level": "info", "text": "Record your income to get a savings-rate recommendation. Try saving 10% of your monthly income."})

    for cat in ("Shopping", "Entertainment"):
        if cur.get(cat, 0) > 0 and cur[cat] >= total_cur * 0.2:
            tips.append({"level": "info", "text": f"{cat} is a large share of your spending. Reducing unnecessary {cat.lower()} could free up cash."})
    return tips


def spending_personality(user):
    """Describe spending habits from real category distribution."""
    m_start, m_end = month_bounds(date.today().year, date.today().month)
    rows = _expenses(user.id, m_start, m_end)
    if not rows:
        return {"label": "Getting Started", "description": "Record expenses to reveal your spending personality."}
    totals = defaultdict(float)
    for t in rows:
        totals[t.category] += float(t.amount)
    top, top_amt = max(totals.items(), key=lambda x: x[1])
    share = top_amt / sum(totals.values())
    labels = {
        "Food & Groceries": "The Home Chef",
        "Transportation": "The Commuter",
        "Shopping": "The Trend Seeker",
        "Education": "The Lifelong Learner",
        "Healthcare": "The Wellness Guardian",
        "Entertainment": "The Experience Collector",
        "Bills & Utilities": "The Steady Planner",
        "Rent & Housing": "The Home Builder",
        "Travel": "The Explorer",
        "Personal Care": "The Self-Care Champion",
    }
    label = labels.get(top, "The Balanced Spender") if share >= 0.25 else "The Balanced Spender"
    return {"label": label, "description": f"Your largest share goes to {top} ({round(share * 100)}% this month)."}


def health_score(user):
    """Transparent score: budget adherence (40), savings rate (40), consistency (20)."""
    today = date.today()
    m_start, m_end = month_bounds(today.year, today.month)
    total = _sum(_expenses(user.id, m_start, m_end))
    income = _sum(_incomes(user.id, m_start, m_end))
    budgets = budget_status(user)
    total_budget = next((b for b in budgets if b["category"] == "__total__"), None)

    adherence = 20
    if total_budget:
        adherence = 40 if total_budget["percent"] <= 100 else max(0, 40 - (total_budget["percent"] - 100))
    savings = 20
    if income > 0:
        rate = max(0, (income - total) / income * 100)
        savings = min(40, rate * 2)
    days_logged = len({t.tx_date for t in _expenses(user.id, m_start, m_end)})
    consistency = min(20, days_logged * 2)
    score = round(adherence + savings + consistency)
    return {
        "score": score,
        "breakdown": {
            "budget_adherence": round(adherence),
            "savings_rate": round(savings),
            "logging_consistency": round(consistency),
        },
    }


def anomalies(user):
    """Detect unusual daily spending versus the user's own 30-day average."""
    today = date.today()
    start = today - timedelta(days=30)
    rows = _expenses(user.id, start, today)
    if len(rows) < 5:
        return []
    per_day = defaultdict(float)
    for t in rows:
        per_day[t.tx_date] += float(t.amount)
    values = list(per_day.values())
    avg = sum(values) / len(values)
    out = []
    for d, amt in per_day.items():
        if avg > 0 and amt > avg * 2.5:
            out.append({"date": d.isoformat(), "amount": round(amt, 2),
                        "text": f"Unusually high spending on {d.strftime('%d %b')}: {round(amt, 2)} vs an average of {round(avg, 2)} per active day."})
    return sorted(out, key=lambda x: x["date"], reverse=True)[:5]