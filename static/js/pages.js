/* SpendWise page renderers. Uses window.SpendWise (defined in app.js). */
(function () {
  "use strict";
  const S = window.SpendWise;
  const { esc, money, fmtDate, $, toast, setMsg, makeChart, chartColors, emptyState } = S;

  const PAGES = {};

  /* ---------- Dashboard ---------- */
  PAGES.dashboard = function (el, user) {
    const d = S.dashboardData(user);
    const budgetTxt = d.budget_total ? money(d.remaining_budget) : "Set a budget";
    const sp = d.savings_progress;
    el.innerHTML = `
      <div class="grid-cards">
        <div class="glass stat"><div class="muted small">Today</div><div class="value">${money(d.today)}</div><div class="sub">Spent today</div></div>
        <div class="glass stat"><div class="muted small">This week</div><div class="value">${money(d.week)}</div><div class="sub">Mon to today</div></div>
        <div class="glass stat"><div class="muted small">This month</div><div class="value">${money(d.month)}</div><div class="sub">Avg ${money(d.avg_daily)} / day</div></div>
        <div class="glass stat"><div class="muted small">This year</div><div class="value">${money(d.year)}</div><div class="sub">Year to date</div></div>
        <div class="glass stat"><div class="muted small">Remaining budget</div><div class="value">${budgetTxt}</div><div class="sub">${d.budget_total ? "of " + money(d.budget_total) : "Add it in Profile"}</div></div>
        <div class="glass stat"><div class="muted small">Top category</div><div class="value" style="font-size:1.2rem">${d.top_category ? esc(d.top_category.name) : "—"}</div><div class="sub">${d.top_category ? money(d.top_category.amount) : "No expenses yet"}</div></div>
      </div>
      <div class="grid-2">
        <div class="glass panel">
          <div class="panel-head"><h2>Income vs expenses</h2><span class="muted small">Last 6 months</span></div>
          <div class="chart-box"><canvas id="ch-monthly"></canvas></div>
        </div>
        <div class="glass panel">
          <div class="panel-head"><h2>Spending by category</h2><span class="muted small">This month</span></div>
          <div class="chart-box"><canvas id="ch-cats"></canvas></div>
        </div>
      </div>
      <div class="grid-2">
        <div class="glass panel">
          <div class="panel-head"><h2>Savings goals</h2><span class="muted small">${sp.percent}% overall</span></div>
          <div class="bar"><span style="width:${sp.percent}%"></span></div>
          <p class="small muted">${money(sp.saved)} saved of ${money(sp.target)} target</p>
          <p class="small">Savings rate this month: <strong>${d.savings_rate === null ? "add income" : d.savings_rate + "%"}</strong></p>
        </div>
        <div class="glass panel">
          <div class="panel-head"><h2>Recent transactions</h2><button class="btn small-btn primary" id="dash-add">+ Add</button></div>
          ${recentTable(d.recent, user)}
        </div>
      </div>`;
    $("#dash-add", el).addEventListener("click", () => openTxForm());
    bindTxRowActions(el);
    const monthly = S.monthlySeries(user.id, 6);
    const c = chartColors();
    makeChart($("#ch-monthly", el), {
      type: "bar",
      data: {
        labels: monthly.map(m => m.label),
        datasets: [
          { label: "Income", data: monthly.map(m => m.income), backgroundColor: "rgba(34,197,94,.7)", borderRadius: 6 },
          { label: "Expenses", data: monthly.map(m => m.expense), backgroundColor: "rgba(139,92,246,.75)", borderRadius: 6 },
        ],
      },
      options: { maintainAspectRatio: false, plugins: { legend: { labels: { color: c.text } } },
        scales: { x: { ticks: { color: c.text }, grid: { color: c.grid } }, y: { ticks: { color: c.text }, grid: { color: c.grid } } } },
    });
    const cats = S.categoryBreakdown(user.id, ...monthRange());
    const catColor = name => (S.userStore(user.id).categories.find(x => x.name === name) || {}).color || "#94a3b8";
    makeChart($("#ch-cats", el), {
      type: "doughnut",
      data: {
        labels: cats.map(x => x.category),
        datasets: [{ data: cats.map(x => x.amount), backgroundColor: cats.map(x => catColor(x.category)), borderWidth: 0 }],
      },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom", labels: { color: c.text } } } },
    });
  };

  function monthRange() {
    const now = new Date();
    const b = S.monthBounds(now.getFullYear(), now.getMonth());
    return [b.start, b.end];
  }

  function recentTable(rows, user) {
    if (!rows.length) return emptyState("🧾", "No transactions yet. Add your first one!");
    return `<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Title</th><th>Category</th><th class="num">Amount</th><th></th></tr></thead>
      <tbody>${rows.map(t => `<tr>
        <td>${fmtDate(t.date)}</td><td>${esc(t.title)}</td>
        <td><span class="chip">${esc(t.category)}</span></td>
        <td class="num ${t.type === "income" ? "amt-income" : "amt-expense"}">${t.type === "income" ? "+" : "−"}${money(t.amount, t.currency)}</td>
        <td><button class="btn small-btn ghost" data-edit="${t.id}">Edit</button></td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  function bindTxRowActions(root) {
    $$row(root, "[data-edit]").forEach(btn => btn.addEventListener("click", () => {
      const tx = S.transactionsFor(S.getUser().id).find(t => t.id === Number(btn.dataset.edit));
      if (tx) openTxForm(tx);
    }));
  }
  function $$row(root, sel) { return Array.from(root.querySelectorAll(sel)); }

  /* ---------- Transactions ---------- */
  let txFilters = { q: "", type: "", category: "", start: "", end: "", min: "", max: "" };

  PAGES.transactions = function (el, user) {
    const cats = S.userStore(user.id).categories;
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head">
          <h2>Transactions</h2>
          <div class="toolbar">
            <button class="btn ghost" id="tx-export">Export CSV</button>
            <button class="btn primary" id="tx-new">+ Add transaction</button>
          </div>
        </div>
        <div class="toolbar" style="margin-bottom:12px">
          <input id="f-q" placeholder="Search title…" value="${esc(txFilters.q)}">
          <select id="f-type"><option value="">All types</option><option value="expense">Expenses</option><option value="income">Income</option></select>
          <select id="f-cat"><option value="">All categories</option>${cats.map(c => `<option>${esc(c.name)}</option>`).join("")}</select>
          <input id="f-start" type="date" value="${txFilters.start}">
          <input id="f-end" type="date" value="${txFilters.end}">
          <input id="f-min" type="number" step="0.01" placeholder="Min" value="${txFilters.min}" style="width:90px">
          <input id="f-max" type="number" step="0.01" placeholder="Max" value="${txFilters.max}" style="width:90px">
          <button class="btn ghost" id="f-reset">Reset</button>
        </div>
        <div id="tx-table"></div>
      </div>`;
    $("#f-type", el).value = txFilters.type;
    $("#f-cat", el).value = txFilters.category;
    const apply = () => {
      txFilters = {
        q: $("#f-q", el).value.trim(), type: $("#f-type", el).value, category: $("#f-cat", el).value,
        start: $("#f-start", el).value, end: $("#f-end", el).value,
        min: $("#f-min", el).value, max: $("#f-max", el).value,
      };
      renderTxTable(user);
    };
    ["#f-q", "#f-type", "#f-cat", "#f-start", "#f-end", "#f-min", "#f-max"].forEach(s => $(s, el).addEventListener("input", apply));
    $("#f-reset", el).addEventListener("click", () => {
      txFilters = { q: "", type: "", category: "", start: "", end: "", min: "", max: "" };
      S.refresh();
    });
    $("#tx-new", el).addEventListener("click", () => openTxForm());
    $("#tx-export", el).addEventListener("click", () => exportCsv(user));
    renderTxTable(user);
  };

  function filteredTx(uid) {
    const f = txFilters;
    return S.transactionsFor(uid).filter(t =>
      (!f.q || t.title.toLowerCase().includes(f.q.toLowerCase())) &&
      (!f.type || t.type === f.type) &&
      (!f.category || t.category === f.category) &&
      (!f.start || t.date >= f.start) && (!f.end || t.date <= f.end) &&
      (!f.min || t.amount >= Number(f.min)) && (!f.max || t.amount <= Number(f.max))
    ).sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.id - a.id));
  }

  function renderTxTable(user) {
    const rows = filteredTx(user.id);
    const wrap = $("#tx-table");
    if (!wrap) return;
    if (!rows.length) { wrap.innerHTML = emptyState("🔍", "No transactions match your filters."); return; }
    wrap.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Method</th><th class="num">Amount</th><th></th></tr></thead>
      <tbody>${rows.map(t => `<tr>
        <td>${fmtDate(t.date)}</td><td>${esc(t.title)}${t.description ? `<div class="muted small">${esc(t.description)}</div>` : ""}</td>
        <td><span class="chip">${esc(t.category)}</span></td><td>${esc(t.payment_method)}</td>
        <td class="num ${t.type === "income" ? "amt-income" : "amt-expense"}">${t.type === "income" ? "+" : "−"}${money(t.amount, t.currency)}</td>
        <td><button class="btn small-btn ghost" data-edit="${t.id}">Edit</button>
            <button class="btn small-btn danger" data-del="${t.id}">Delete</button></td>
      </tr>`).join("")}</tbody></table></div>`;
    wrap.querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", () => {
      openTxForm(S.transactionsFor(user.id).find(t => t.id === Number(b.dataset.edit)));
    }));
    wrap.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => {
      if (!S.confirmDialog("Delete this transaction?")) return;
      const store = S.userStore(user.id);
      store.transactions = store.transactions.filter(t => t.id !== Number(b.dataset.del));
      S.saveDB(S.db);
      toast("Transaction deleted");
      S.refresh();
    }));
  }

  function exportCsv(user) {
    const rows = S.transactionsFor(user.id).slice().sort((a, b) => (a.date > b.date ? 1 : -1));
    const header = ["date", "type", "title", "amount", "currency", "category", "payment_method", "description"];
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [header.join(",")].concat(rows.map(t =>
      [t.date, t.type, t.title, t.amount, t.currency, t.category, t.payment_method, t.description || ""].map(q).join(",")));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "spendwise-export.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* Add / edit transaction modal */
  function openTxForm(tx) {
    const user = S.getUser();
    const form = $("#tx-form");
    form.reset();
    S.setMsg($("#tx-msg"), "");
    const cats = S.userStore(user.id).categories;
    $("#tx-category").innerHTML = cats.map(c => `<option>${esc(c.name)}</option>`).join("");
    $("#tx-modal-title").textContent = tx ? "Edit transaction" : "Add transaction";
    form.id.value = tx ? tx.id : "";
    form.type.value = tx ? tx.type : "expense";
    form.amount.value = tx ? tx.amount : "";
    form.title.value = tx ? tx.title : "";
    form.category.value = tx ? tx.category : (cats[0] ? cats[0].name : "");
    form.date.value = tx ? tx.date : S.todayISO();
    form.payment_method.value = tx ? tx.payment_method : "Cash";
    form.currency.value = tx ? tx.currency : user.currency;
    form.description.value = tx ? tx.description : "";
    S.openModal("tx-modal");
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const amount = Number(f.get("amount"));
      const title = String(f.get("title")).trim();
      if (!title) return S.setMsg($("#tx-msg"), "Title is required");
      if (!(amount > 0)) return S.setMsg($("#tx-msg"), "Amount must be greater than zero");
      if (!f.get("date")) return S.setMsg($("#tx-msg"), "Date is required");
      const store = S.userStore(user.id);
      const data = {
        type: f.get("type"), title: title.slice(0, 150), amount: S.round2(amount),
        category: f.get("category"), payment_method: f.get("payment_method"),
        currency: f.get("currency"), date: f.get("date"), description: String(f.get("description") || "").slice(0, 1000),
      };
      if (f.get("id")) {
        const idx = store.transactions.findIndex(t => t.id === Number(f.get("id")));
        if (idx >= 0) store.transactions[idx] = { ...store.transactions[idx], ...data };
        toast("Transaction updated");
      } else {
        store.transactions.push({ id: S.nextId("tx"), ...data });
        toast("Transaction added");
      }
      S.saveDB(S.db);
      S.closeModal("tx-modal");
      S.refresh();
    };
  }

  /* ---------- Budgets ---------- */
  PAGES.budgets = function (el, user) {
    const statuses = S.budgetStatus(user.id);
    const cats = S.userStore(user.id).categories;
    const used = new Set(statuses.map(s => s.category));
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Monthly budgets</h2></div>
        <form id="budget-form" class="toolbar">
          <select name="category" required>
            <option value="__total__">Overall monthly budget</option>
            ${cats.filter(c => !used.has(c.name)).map(c => `<option>${esc(c.name)}</option>`).join("")}
          </select>
          <input name="limit" type="number" step="0.01" min="1" placeholder="Limit" required>
          <button class="btn primary" type="submit">Save budget</button>
        </form>
        <p id="budget-msg" class="msg"></p>
      </div>
      <div class="glass panel">
        ${statuses.length ? statuses.map(budgetRow).join("") : emptyState("🎯", "No budgets yet. Set a monthly limit above.")}
      </div>`;
    $("#budget-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const limit = Number(f.get("limit"));
      if (!(limit > 0)) return S.setMsg($("#budget-msg"), "Limit must be greater than zero");
      const category = f.get("category");
      const store = S.userStore(user.id);
      const existing = store.budgets.find(b => b.category === category);
      if (existing) existing.limit = S.round2(limit);
      else store.budgets.push({ id: S.nextId("budget"), category, limit: S.round2(limit) });
      if (category === "__total__") user.monthly_budget = S.round2(limit), S.persistUser();
      S.saveDB(S.db);
      toast("Budget saved");
      S.refresh();
    });
    el.querySelectorAll("[data-budel]").forEach(b => b.addEventListener("click", () => {
      const store = S.userStore(user.id);
      store.budgets = store.budgets.filter(x => x.id !== Number(b.dataset.budel));
      S.saveDB(S.db);
      toast("Budget removed");
      S.refresh();
    }));
  };

  function budgetRow(b) {
    const label = b.category === "__total__" ? "Overall monthly budget" : b.category;
    const cls = b.status === "exceeded" ? "exceeded" : b.status === "warning" ? "warning" : "";
    const note = b.status === "exceeded" ? "⚠️ Budget exceeded" : b.status === "warning" ? "Approaching limit" : "On track";
    return `<div class="goal" style="margin-bottom:12px">
      <div class="panel-head" style="margin-bottom:6px">
        <strong>${esc(label)}</strong>
        <span class="muted small">${money(b.spent)} of ${money(b.limit)} · ${note}</span>
      </div>
      <div class="bar"><span class="${cls}" style="width:${Math.min(100, b.percent)}%"></span></div>
      <div class="panel-head" style="margin-top:8px">
        <span class="small muted">${b.remaining >= 0 ? money(b.remaining) + " left" : money(-b.remaining) + " over"} · ${b.percent}%</span>
        <button class="btn small-btn danger" data-budel="${b.id}">Remove</button>
      </div>
    </div>`;
  }

  /* ---------- Savings goals ---------- */
  PAGES.goals = function (el, user) {
    const goals = S.userStore(user.id).goals;
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>New savings goal</h2></div>
        <form id="goal-form" class="toolbar">
          <input name="name" placeholder="Goal name" required maxlength="120">
          <input name="target" type="number" step="0.01" min="1" placeholder="Target amount" required>
          <input name="saved" type="number" step="0.01" min="0" placeholder="Already saved" value="0">
          <input name="target_date" type="date">
          <button class="btn primary" type="submit">Add goal</button>
        </form>
        <p id="goal-msg" class="msg"></p>
      </div>
      <div class="glass panel">
        <h2>Your goals</h2>
        ${goals.length ? goals.map(g => goalCard(g)).join("") : emptyState("🏦", "No savings goals yet. Create one above.")}
      </div>`;
    $("#goal-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const target = Number(f.get("target")), saved = Number(f.get("saved") || 0);
      if (!String(f.get("name")).trim()) return S.setMsg($("#goal-msg"), "Goal name is required");
      if (!(target > 0)) return S.setMsg($("#goal-msg"), "Target must be greater than zero");
      if (saved < 0) return S.setMsg($("#goal-msg"), "Saved amount cannot be negative");
      S.userStore(user.id).goals.push({ id: S.nextId("goal"), name: String(f.get("name")).trim().slice(0, 120),
        target: S.round2(target), saved: S.round2(saved), target_date: f.get("target_date") || null });
      S.saveDB(S.db);
      toast("Goal created");
      S.refresh();
    });
    el.querySelectorAll("[data-addsave]").forEach(b => b.addEventListener("click", () => {
      const amt = Number(prompt("Amount to add to this goal:"));
      if (!(amt > 0)) return;
      const g = S.userStore(user.id).goals.find(x => x.id === Number(b.dataset.addsave));
      if (g) g.saved = S.round2(g.saved + amt);
      S.saveDB(S.db);
      toast(g && g.saved >= g.target ? "🎉 Goal reached!" : "Savings added");
      S.refresh();
    }));
    el.querySelectorAll("[data-goaldel]").forEach(b => b.addEventListener("click", () => {
      if (!S.confirmDialog("Delete this goal?")) return;
      const store = S.userStore(user.id);
      store.goals = store.goals.filter(x => x.id !== Number(b.dataset.goaldel));
      S.saveDB(S.db);
      toast("Goal deleted");
      S.refresh();
    }));
  };

  function goalCard(g) {
    const pct = g.target ? Math.min(100, S.round2(g.saved / g.target * 100)) : 0;
    const done = g.saved >= g.target && g.target > 0;
    return `<div class="goal ${done ? "done" : ""}">
      <div class="panel-head">
        <strong>${esc(g.name)} ${done ? "✅" : ""}</strong>
        <span class="muted small">${money(g.saved)} of ${money(g.target)}${g.target_date ? " · by " + fmtDate(g.target_date) : ""}</span>
      </div>
      <div class="bar" style="margin:8px 0"><span style="width:${pct}%"></span></div>
      <div class="panel-head">
        <span class="small muted">${pct}% complete</span>
        <span class="toolbar">
          <button class="btn small-btn primary" data-addsave="${g.id}">+ Add savings</button>
          <button class="btn small-btn danger" data-goaldel="${g.id}">Delete</button>
        </span>
      </div>
    </div>`;
  }

  /* ---------- Reports ---------- */
  PAGES.reports = function (el, user) {
    const now = new Date();
    const b = S.monthBounds(now.getFullYear(), now.getMonth());
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Report period</h2><button class="btn ghost" id="rep-csv">Export CSV</button></div>
        <div class="toolbar">
          <label style="margin:0">From<input id="rep-start" type="date" value="${b.start}"></label>
          <label style="margin:0">To<input id="rep-end" type="date" value="${b.end}"></label>
          <button class="btn primary" id="rep-run">Generate</button>
        </div>
        <p id="rep-msg" class="msg"></p>
      </div>
      <div id="rep-body"></div>`;
    const run = () => {
      const start = $("#rep-start").value, end = $("#rep-end").value;
      if (!start || !end) return S.setMsg($("#rep-msg"), "Choose both dates");
      if (end < start) return S.setMsg($("#rep-msg"), "End date must be after start date");
      S.setMsg($("#rep-msg"), "");
      renderReport(user, start, end);
    };
    $("#rep-run").addEventListener("click", run);
    $("#rep-csv").addEventListener("click", () => {
      PAGES.transactions && exportFromReport(user);
    });
    run();
  };

  function exportFromReport(user) {
    const rows = S.transactionsFor(user.id);
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["date,type,title,amount,currency,category,payment_method,description"].concat(
      rows.slice().sort((a, b) => (a.date > b.date ? 1 : -1))
        .map(t => [t.date, t.type, t.title, t.amount, t.currency, t.category, t.payment_method, t.description || ""].map(q).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "spendwise-export.csv";
    a.click();
  }

  function renderReport(user, start, end) {
    const income = S.sumAmounts(S.incomesIn(user.id, start, end));
    const expense = S.sumAmounts(S.expensesIn(user.id, start, end));
    const net = S.round2(income - expense);
    const cats = S.categoryBreakdown(user.id, start, end);
    const days = [];
    const perDay = {};
    S.expensesIn(user.id, start, end).forEach(t => { perDay[t.date] = (perDay[t.date] || 0) + Number(t.amount); });
    for (let d = new Date(start + "T00:00:00"), last = new Date(end + "T00:00:00"); d <= last; d.setDate(d.getDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      days.push({ date: iso, amount: S.round2(perDay[iso] || 0) });
    }
    const nz = days.filter(x => x.amount > 0);
    const hi = nz.length ? nz.reduce((a, b) => (b.amount > a.amount ? b : a)) : null;
    const lo = nz.length ? nz.reduce((a, b) => (b.amount < a.amount ? b : a)) : null;
    const body = $("#rep-body");
    body.innerHTML = `
      <div class="grid-cards">
        <div class="glass stat"><div class="muted small">Income</div><div class="value amt-income">${money(income)}</div></div>
        <div class="glass stat"><div class="muted small">Expenses</div><div class="value amt-expense">${money(expense)}</div></div>
        <div class="glass stat"><div class="muted small">Net</div><div class="value">${money(net)}</div></div>
        <div class="glass stat"><div class="muted small">Highest day</div><div class="value" style="font-size:1.1rem">${hi ? fmtDate(hi.date) : "—"}</div><div class="sub">${hi ? money(hi.amount) : ""}</div></div>
        <div class="glass stat"><div class="muted small">Lowest day</div><div class="value" style="font-size:1.1rem">${lo ? fmtDate(lo.date) : "—"}</div><div class="sub">${lo ? money(lo.amount) : ""}</div></div>
      </div>
      <div class="grid-2" style="margin-top:14px">
        <div class="glass panel"><div class="panel-head"><h2>Daily spending</h2></div><div class="chart-box"><canvas id="rep-daily"></canvas></div></div>
        <div class="glass panel"><div class="panel-head"><h2>By category</h2></div>
          ${cats.length ? `<div class="table-wrap"><table><thead><tr><th>Category</th><th class="num">Amount</th><th class="num">Share</th></tr></thead><tbody>
            ${cats.map(c => `<tr><td>${esc(c.category)}</td><td class="num">${money(c.amount)}</td><td class="num">${c.percent}%</td></tr>`).join("")}
          </tbody></table></div>` : emptyState("📭", "No expenses in this period.")}
        </div>
      </div>`;
    const c = chartColors();
    makeChart($("#rep-daily"), {
      type: "line",
      data: { labels: days.map(d => d.date.slice(5)), datasets: [{ label: "Spent", data: days.map(d => d.amount),
        borderColor: "#8b5cf6", backgroundColor: "rgba(139,92,246,.2)", fill: true, tension: .35, pointRadius: 0 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } }, y: { ticks: { color: c.text }, grid: { color: c.grid } } } },
    });
  }

  /* ---------- SpendWise AI ---------- */
  PAGES.insights = function (el, user) {
    const tips = S.insightsFor(user);
    const p = S.personalityFor(user);
    const h = S.healthFor(user);
    const anomalies = S.anomaliesFor(user.id);
    const color = h.score >= 70 ? "#22c55e" : h.score >= 40 ? "#f59e0b" : "#ef4444";
    el.innerHTML = `
      <div class="grid-2">
        <div class="glass panel">
          <div class="panel-head"><h2>Financial health score</h2></div>
          <div class="score-ring" style="background:conic-gradient(${color} ${h.score * 3.6}deg, rgba(255,255,255,.08) 0)">
            <div class="inner">${h.score}</div>
          </div>
          <p class="small muted" style="text-align:center">Budget adherence ${h.breakdown.budget_adherence}/40 · Savings ${h.breakdown.savings_rate}/40 · Consistency ${h.breakdown.logging_consistency}/20</p>
        </div>
        <div class="glass panel">
          <div class="panel-head"><h2>Spending personality</h2></div>
          <div class="grid-cards" style="grid-template-columns:1fr"><div class="stat" style="padding:14px">
            <div class="value" style="font-size:1.3rem">${esc(p.label)}</div>
            <div class="sub">${esc(p.description)}</div></div></div>
        </div>
      </div>
      <div class="glass panel">
        <div class="panel-head"><h2>Smart tips</h2><span class="muted small">Based on your real data</span></div>
        ${tips.map(t => `<div class="tip ${esc(t.level)}">${esc(t.text)}</div>`).join("")}
      </div>
      <div class="glass panel">
        <div class="panel-head"><h2>Unusual spending</h2></div>
        ${anomalies.length ? anomalies.map(a => `<div class="tip warning">${esc(a.text)}</div>`).join("")
          : emptyState("✅", "No unusual spikes detected in the last 30 days.")}
      </div>`;
  };

  /* ---------- Categories ---------- */
  PAGES.categories = function (el, user) {
    const cats = S.userStore(user.id).categories.slice().sort((a, b) => a.name.localeCompare(b.name));
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Add category</h2></div>
        <form id="cat-form" class="toolbar">
          <input name="name" placeholder="Category name" required maxlength="80">
          <input name="color" type="color" value="#8b5cf6" title="Colour">
          <button class="btn primary" type="submit">Add</button>
        </form>
        <p id="cat-msg" class="msg"></p>
      </div>
      <div class="glass panel">
        <h2>Your categories</h2>
        ${cats.length ? `<div class="table-wrap"><table><thead><tr><th>Colour</th><th>Name</th><th></th></tr></thead><tbody>
          ${cats.map(c => `<tr>
            <td><span style="display:inline-block;width:18px;height:18px;border-radius:50%;background:${esc(c.color)}"></span></td>
            <td>${esc(c.name)}</td>
            <td><button class="btn small-btn danger" data-catdel="${c.id}">Delete</button></td>
          </tr>`).join("")}</tbody></table></div>`
          : emptyState("🏷️", "No categories yet.")}
      </div>`;
    $("#cat-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const name = String(f.get("name")).trim();
      if (!name) return S.setMsg($("#cat-msg"), "Category name is required");
      const store = S.userStore(user.id);
      if (store.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
        return S.setMsg($("#cat-msg"), "Category already exists");
      }
      store.categories.push({ id: S.nextId("cat"), name: name.slice(0, 80), color: f.get("color") });
      S.saveDB(S.db);
      toast("Category added");
      S.refresh();
    });
    el.querySelectorAll("[data-catdel]").forEach(b => b.addEventListener("click", () => {
      const store = S.userStore(user.id);
      const cat = store.categories.find(c => c.id === Number(b.dataset.catdel));
      if (!cat) return;
      if (!S.confirmDialog(`Delete "${cat.name}"? Its records move to Other Expenses.`)) return;
      store.transactions.forEach(t => { if (t.category === cat.name) t.category = "Other Expenses"; });
      store.budgets = store.budgets.filter(x => x.category !== cat.name);
      store.categories = store.categories.filter(c => c.id !== cat.id);
      S.saveDB(S.db);
      toast("Category deleted");
      S.refresh();
    }));
  };

  /* ---------- Profile ---------- */
  PAGES.profile = function (el, user) {
    const cur = user.currency;
    el.innerHTML = `
      <div class="grid-2">
        <div class="glass panel">
          <h2>Profile</h2>
          <form id="profile-form" class="auth-form">
            <label>Full name<input name="name" value="${esc(user.name)}" required maxlength="120"></label>
            <label>Email<input value="${esc(user.email)}" disabled></label>
            <label>Currency<select name="currency">${S.CURRENCIES.map(c => `<option ${c === cur ? "selected" : ""}>${c}</option>`).join("")}</select></label>
            <label>Monthly income<input name="monthly_income" type="number" step="0.01" min="0" value="${user.monthly_income}"></label>
            <label>Monthly budget<input name="monthly_budget" type="number" step="0.01" min="0" value="${user.monthly_budget}"></label>
            <button class="btn primary full" type="submit">Save profile</button>
            <p id="profile-msg" class="msg"></p>
          </form>
        </div>
        <div class="glass panel">
          <h2>Change password</h2>
          <form id="pw-form" class="auth-form">
            <label>Current password<input name="current" type="password" required></label>
            <label>New password (min 8)<input name="next" type="password" minlength="8" required></label>
            <button class="btn primary full" type="submit">Update password</button>
            <p id="pw-msg" class="msg"></p>
          </form>
          <h2 style="margin-top:22px">Data</h2>
          <p class="small muted">Your data is stored in this browser. Export a backup any time.</p>
          <button class="btn ghost" id="export-all">Export transactions (CSV)</button>
        </div>
      </div>`;
    $("#profile-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const name = String(f.get("name")).trim();
      const income = Number(f.get("monthly_income") || 0), budget = Number(f.get("monthly_budget") || 0);
      if (!name) return S.setMsg($("#profile-msg"), "Name is required");
      if (income < 0 || budget < 0) return S.setMsg($("#profile-msg"), "Income and budget cannot be negative");
      const real = S.db.users.find(u => u.id === user.id);
      real.name = name.slice(0, 120);
      real.currency = f.get("currency");
      real.monthly_income = S.round2(income);
      real.monthly_budget = S.round2(budget);
      S.saveDB(S.db);
      S.setUser(real);
      S.updateUserHeader();
      S.setMsg($("#profile-msg"), "Profile saved", true);
      toast("Profile saved");
    });
    $("#pw-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const real = S.db.users.find(u => u.id === user.id);
      const hash = (pw) => { let h = 5381; for (let i = 0; i < pw.length; i++) h = ((h << 5) + h + pw.charCodeAt(i)) | 0; return "h" + (h >>> 0).toString(16); };
      if (real.password_hash !== hash(f.get("current"))) return S.setMsg($("#pw-msg"), "Current password is incorrect");
      real.password_hash = hash(f.get("next"));
      S.saveDB(S.db);
      e.target.reset();
      S.setMsg($("#pw-msg"), "Password updated", true);
    });
    $("#export-all", el).addEventListener("click", () => exportFromReport(user));
  };

  window.SpendWisePages = PAGES;
})();