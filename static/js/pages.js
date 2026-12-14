/* SpendWise page renderers. Uses window.SpendWise (defined in app.js). */
(function () {
  "use strict";
  const S = window.SpendWise;
  const { esc, money, fmtDate, $, toast, makeChart, chartColors, emptyState } = S;

  const PAGES = {};
  let txFilters = { q: "", type: "", category: "", start: "", end: "", min: "", max: "" };

  /* ---------- Shared helpers ---------- */
  function currentMonthRange() {
    const now = new Date();
    const b = S.monthBounds(now.getFullYear(), now.getMonth());
    return [b.start, b.end];
  }

  function catColorFor(uid, name) {
    const c = S.userStore(uid).categories.find(x => x.name === name);
    return c ? c.color : "#94a08f";
  }

  function recentTable(rows) {
    if (!rows.length) return emptyState("i-receipt", "No transactions yet. Add your first one!");
    return `<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Title</th><th>Category</th><th class="num">Amount</th><th></th></tr></thead>
      <tbody>${rows.map(t => `<tr>
        <td>${fmtDate(t.date)}</td><td>${esc(t.title)}</td>
        <td><span class="chip">${esc(t.category)}</span></td>
        <td class="num ${t.type === "income" ? "amt-income" : "amt-expense"}">${t.type === "income" ? "+" : "−"}${money(t.amount, t.currency)}</td>
        <td><button class="btn small-btn ghost" data-edit="${t.id}">Edit</button></td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  function csvQuote(v) { return `"${String(v ?? "").replace(/"/g, '""')}"`; }

  function downloadCsv(rows) {
    const header = ["date", "type", "title", "amount", "currency", "category", "payment_method", "description"];
    const lines = [header.join(",")].concat(rows
      .slice()
      .sort((a, b) => (a.date > b.date ? 1 : -1))
      .map(t => [t.date, t.type, t.title, t.amount, t.currency, t.category, t.payment_method, t.description || ""]
        .map(csvQuote).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "spendwise-export.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- Dashboard ---------- */
  PAGES.dashboard = function (el, user) {
    const d = S.dashboardData(user);
    const sp = d.savings_progress;
    const budgetTxt = d.budget_total ? money(d.remaining_budget) : "Set a budget";
    el.innerHTML = `
      <div class="grid-cards">
        <div class="glass stat"><div class="muted small">Today</div><div class="value">${money(d.today)}</div><div class="sub">Spent today</div></div>
        <div class="glass stat"><div class="muted small">This week</div><div class="value">${money(d.week)}</div><div class="sub">Mon to today</div></div>
        <div class="glass stat"><div class="muted small">This month</div><div class="value">${money(d.month)}</div><div class="sub">Avg ${money(d.avg_daily)} / day</div></div>
        <div class="glass stat"><div class="muted small">This year</div><div class="value">${money(d.year)}</div><div class="sub">Year to date</div></div>
        <div class="glass stat"><div class="muted small">Remaining budget</div><div class="value">${budgetTxt}</div><div class="sub">${d.budget_total ? "of " + money(d.budget_total) : "Add it in Settings"}</div></div>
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
          <div class="panel-head"><h2>Recent transactions</h2><button class="btn small-btn primary" id="dash-add">${S.icon("i-plus")} Add</button></div>
          ${recentTable(d.recent)}
        </div>
      </div>`;

    $("#dash-add", el).addEventListener("click", () => openTxForm());
    el.querySelectorAll("[data-edit]").forEach(btn => btn.addEventListener("click", () => {
      const tx = S.transactionsFor(user.id).find(t => t.id === Number(btn.dataset.edit));
      if (tx) openTxForm(tx);
    }));

    const c = chartColors();
    const monthly = S.monthlySeries(user.id, 6);
    const axis = { x: { ticks: { color: c.text }, grid: { color: c.grid } }, y: { ticks: { color: c.text }, grid: { color: c.grid } } };
    makeChart($("#ch-monthly", el), {
      type: "bar",
      data: {
        labels: monthly.map(m => m.label),
        datasets: [
          { label: "Income", data: monthly.map(m => m.income), backgroundColor: "rgba(62,207,163,.75)", borderRadius: 6 },
          { label: "Expenses", data: monthly.map(m => m.expense), backgroundColor: "rgba(232,163,61,.8)", borderRadius: 6 },
        ],
      },
      options: { maintainAspectRatio: false, plugins: { legend: { labels: { color: c.text } } }, scales: axis },
    });
    const cats = S.categoryBreakdown(user.id, ...currentMonthRange());
    makeChart($("#ch-cats", el), {
      type: "doughnut",
      data: {
        labels: cats.map(x => x.category),
        datasets: [{ data: cats.map(x => x.amount), backgroundColor: cats.map(x => catColorFor(user.id, x.category)), borderWidth: 0 }],
      },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom", labels: { color: c.text } } } },
    });
  };

  /* ---------- Transactions ---------- */
  PAGES.transactions = function (el, user) {
    const cats = S.userStore(user.id).categories;
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head">
          <h2>Transactions</h2>
          <div class="toolbar">
            <button class="btn ghost" id="tx-export">${S.icon("i-download")} Export CSV</button>
            <button class="btn primary" id="tx-new">${S.icon("i-plus")} Add transaction</button>
          </div>
        </div>
        <div class="toolbar" style="margin-bottom:12px">
          <input id="f-q" type="search" placeholder="Search title…" value="${esc(txFilters.q)}" aria-label="Search by title">
          <select id="f-type" aria-label="Filter by type">
            <option value="">All types</option><option value="expense">Expenses</option><option value="income">Income</option>
          </select>
          <select id="f-cat" aria-label="Filter by category"><option value="">All categories</option>${cats.map(c => `<option>${esc(c.name)}</option>`).join("")}</select>
          <input id="f-start" type="date" value="${txFilters.start}" aria-label="Start date">
          <input id="f-end" type="date" value="${txFilters.end}" aria-label="End date">
          <input id="f-min" type="number" step="0.01" placeholder="Min" value="${txFilters.min}" style="width:90px" aria-label="Minimum amount">
          <input id="f-max" type="number" step="0.01" placeholder="Max" value="${txFilters.max}" style="width:90px" aria-label="Maximum amount">
          <button class="btn ghost" id="f-reset">Reset</button>
        </div>
        <div id="tx-table"></div>
      </div>`;
    $("#f-type", el).value = txFilters.type;
    $("#f-cat", el).value = txFilters.category;

    const readFilters = () => {
      txFilters = {
        q: $("#f-q", el).value.trim(), type: $("#f-type", el).value, category: $("#f-cat", el).value,
        start: $("#f-start", el).value, end: $("#f-end", el).value,
        min: $("#f-min", el).value, max: $("#f-max", el).value,
      };
      renderTxTable(user);
    };
    ["#f-q", "#f-type", "#f-cat", "#f-start", "#f-end", "#f-min", "#f-max"]
      .forEach(sel => $(sel, el).addEventListener("input", readFilters));
    $("#f-reset", el).addEventListener("click", () => {
      txFilters = { q: "", type: "", category: "", start: "", end: "", min: "", max: "" };
      S.refresh();
    });
    $("#tx-new", el).addEventListener("click", () => openTxForm());
    $("#tx-export", el).addEventListener("click", () => downloadCsv(S.transactionsFor(user.id)));
    renderTxTable(user);
  };

  function filteredTx(uid) {
    const f = txFilters;
    return S.transactionsFor(uid)
      .filter(t =>
        (!f.q || t.title.toLowerCase().includes(f.q.toLowerCase())) &&
        (!f.type || t.type === f.type) &&
        (!f.category || t.category === f.category) &&
        (!f.start || t.date >= f.start) && (!f.end || t.date <= f.end) &&
        (!f.min || t.amount >= Number(f.min)) && (!f.max || t.amount <= Number(f.max)))
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.id - a.id));
  }

  function renderTxTable(user) {
    const wrap = $("#tx-table");
    if (!wrap) return;
    const rows = filteredTx(user.id);
    if (!rows.length) { wrap.innerHTML = emptyState("i-search", "No transactions match your filters."); return; }
    wrap.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Method</th><th class="num">Amount</th><th></th></tr></thead>
      <tbody>${rows.map(t => `<tr>
        <td>${fmtDate(t.date)}</td>
        <td>${esc(t.title)}${t.description ? `<div class="muted small">${esc(t.description)}</div>` : ""}</td>
        <td><span class="chip">${esc(t.category)}</span></td>
        <td>${esc(t.payment_method)}</td>
        <td class="num ${t.type === "income" ? "amt-income" : "amt-expense"}">${t.type === "income" ? "+" : "−"}${money(t.amount, t.currency)}</td>
        <td>
          <button class="btn small-btn ghost" data-edit="${t.id}">Edit</button>
          <button class="btn small-btn danger" data-del="${t.id}">Delete</button>
        </td>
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

  /* Add / edit transaction modal (shared by Dashboard and Transactions) */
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
        category: f.get("category"), payment_method: f.get("payment_method"), currency: f.get("currency"),
        date: f.get("date"), description: String(f.get("description") || "").slice(0, 1000),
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
    const available = cats.filter(c => !used.has(c.name));
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Monthly budgets</h2></div>
        <form id="budget-form" class="toolbar">
          <select name="category" required aria-label="Budget category">
            <option value="__total__">Overall monthly budget</option>
            ${available.map(c => `<option>${esc(c.name)}</option>`).join("")}
          </select>
          <input name="limit" type="number" step="0.01" min="1" placeholder="Limit" required aria-label="Budget limit">
          <button class="btn primary" type="submit">Save budget</button>
        </form>
        <p id="budget-msg" class="msg" role="alert" aria-live="polite"></p>
      </div>
      <div class="glass panel">
        ${statuses.length ? statuses.map(budgetRow).join("")
          : emptyState("i-target", "No budgets yet. Set a monthly limit above.")}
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
      if (category === "__total__") {
        user.monthly_budget = S.round2(limit);
        S.persistUser();
      }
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
    const note = b.status === "exceeded" ? "Budget exceeded" : b.status === "warning" ? "Approaching limit" : "On track";
    const leftText = b.remaining >= 0 ? `${money(b.remaining)} left` : `${money(-b.remaining)} over`;
    return `<div class="goal">
      <div class="panel-head" style="margin-bottom:6px">
        <strong>${esc(label)}</strong>
        <span class="muted small">${money(b.spent)} of ${money(b.limit)} · ${note}</span>
      </div>
      <div class="bar"><span class="${cls}" style="width:${Math.min(100, b.percent)}%"></span></div>
      <div class="panel-head" style="margin-top:8px">
        <span class="small muted">${leftText} · ${b.percent}%</span>
        <button class="btn small-btn danger" data-budel="${b.id}">${S.icon("i-trash")} Remove</button>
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
          <input name="name" placeholder="Goal name" required maxlength="120" aria-label="Goal name">
          <input name="target" type="number" step="0.01" min="1" placeholder="Target amount" required aria-label="Target amount">
          <input name="saved" type="number" step="0.01" min="0" placeholder="Already saved" value="0" aria-label="Already saved">
          <input name="target_date" type="date" aria-label="Target date">
          <button class="btn primary" type="submit">Add goal</button>
        </form>
        <p id="goal-msg" class="msg" role="alert" aria-live="polite"></p>
      </div>
      <div class="glass panel">
        <h2>Your goals</h2>
        ${goals.length ? goals.map(goalCard).join("")
          : emptyState("i-vault", "No savings goals yet. Create one above.")}
      </div>`;

    $("#goal-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const target = Number(f.get("target")), saved = Number(f.get("saved") || 0);
      const name = String(f.get("name")).trim();
      if (!name) return S.setMsg($("#goal-msg"), "Goal name is required");
      if (!(target > 0)) return S.setMsg($("#goal-msg"), "Target must be greater than zero");
      if (saved < 0) return S.setMsg($("#goal-msg"), "Saved amount cannot be negative");
      S.userStore(user.id).goals.push({
        id: S.nextId("goal"), name: name.slice(0, 120),
        target: S.round2(target), saved: S.round2(saved), target_date: f.get("target_date") || null,
      });
      S.saveDB(S.db);
      toast("Goal created");
      S.refresh();
    });

    // Inline "add savings" (no window.prompt: works in restricted previews, keyboard accessible).
    el.querySelectorAll("[data-addsave]").forEach(b => b.addEventListener("click", () => {
      const input = el.querySelector(`[data-save-input="${b.dataset.addsave}"]`);
      const amt = Number(input && input.value);
      if (!(amt > 0)) { toast("Enter an amount greater than zero", "err"); input && input.focus(); return; }
      const g = S.userStore(user.id).goals.find(x => x.id === Number(b.dataset.addsave));
      if (g) g.saved = S.round2(g.saved + amt);
      S.saveDB(S.db);
      toast(g && g.saved >= g.target ? "Goal reached!" : "Savings added");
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
        <strong>${esc(g.name)} ${done ? S.icon("i-check") : ""}</strong>
        <span class="muted small">${money(g.saved)} of ${money(g.target)}${g.target_date ? " · by " + fmtDate(g.target_date) : ""}</span>
      </div>
      <div class="bar" style="margin:8px 0"><span style="width:${pct}%"></span></div>
      <div class="panel-head">
        <span class="small muted">${pct}% complete</span>
        <span class="toolbar">
          <span class="addsave">
            <input type="number" step="0.01" min="0.01" placeholder="Amount" data-save-input="${g.id}" aria-label="Amount to add to ${esc(g.name)}">
            <button class="btn small-btn primary" data-addsave="${g.id}">Add</button>
          </span>
          <button class="btn small-btn danger" data-goaldel="${g.id}" aria-label="Delete ${esc(g.name)}">${S.icon("i-trash")}</button>
        </span>
      </div>
    </div>`;
  }

  /* ---------- Reports ---------- */
  PAGES.reports = function (el, user) {
    const [start0, end0] = currentMonthRange();
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Report period</h2><button class="btn ghost" id="rep-csv">${S.icon("i-download")} Export CSV</button></div>
        <div class="toolbar">
          <label style="margin:0">From<input id="rep-start" type="date" value="${start0}"></label>
          <label style="margin:0">To<input id="rep-end" type="date" value="${end0}"></label>
          <button class="btn primary" id="rep-run">Generate</button>
        </div>
        <p id="rep-msg" class="msg" role="alert" aria-live="polite"></p>
      </div>
      <div id="rep-body"></div>`;

    const run = () => {
      const start = $("#rep-start").value, end = $("#rep-end").value;
      if (!start || !end) return S.setMsg($("#rep-msg"), "Choose both dates");
      if (end < start) return S.setMsg($("#rep-msg"), "End date must be after start date");
      // Cap the range so the day-by-day loop and chart stay fast and readable.
      const days = Math.round((new Date(end + "T00:00:00") - new Date(start + "T00:00:00")) / 86400000) + 1;
      if (days > 366) return S.setMsg($("#rep-msg"), "Please choose a range of one year (366 days) or less");
      S.setMsg($("#rep-msg"), "");
      renderReport(user, start, end);
    };
    $("#rep-run", el).addEventListener("click", run);
    $("#rep-csv", el).addEventListener("click", () => downloadCsv(S.transactionsFor(user.id)));
    run();
  };

  function renderReport(user, start, end) {
    const income = S.sumAmounts(S.incomesIn(user.id, start, end));
    const expense = S.sumAmounts(S.expensesIn(user.id, start, end));
    const net = S.round2(income - expense);
    const cats = S.categoryBreakdown(user.id, start, end);

    const perDay = {};
    S.expensesIn(user.id, start, end).forEach(t => { perDay[t.date] = (perDay[t.date] || 0) + Number(t.amount); });
    // Local-date keys (never toISOString: it is UTC and can shift the day).
    const days = [];
    for (let d = new Date(start + "T00:00:00"), last = new Date(end + "T00:00:00"); d <= last; d.setDate(d.getDate() + 1)) {
      const iso = S.dateKey(d);
      days.push({ date: iso, amount: S.round2(perDay[iso] || 0) });
    }
    const nonZero = days.filter(x => x.amount > 0);
    const hi = nonZero.length ? nonZero.reduce((a, b) => (b.amount > a.amount ? b : a)) : null;
    const lo = nonZero.length ? nonZero.reduce((a, b) => (b.amount < a.amount ? b : a)) : null;

    $("#rep-body").innerHTML = `
      <div class="grid-cards">
        <div class="glass stat income"><div class="muted small">Income</div><div class="value">${money(income)}</div></div>
        <div class="glass stat expense"><div class="muted small">Expenses</div><div class="value">${money(expense)}</div></div>
        <div class="glass stat"><div class="muted small">Net</div><div class="value">${money(net)}</div></div>
        <div class="glass stat"><div class="muted small">Highest day</div>
          <div class="value" style="font-size:1.1rem">${hi ? fmtDate(hi.date) : "—"}</div>
          <div class="sub">${hi ? money(hi.amount) : ""}</div></div>
        <div class="glass stat"><div class="muted small">Lowest day</div>
          <div class="value" style="font-size:1.1rem">${lo ? fmtDate(lo.date) : "—"}</div>
          <div class="sub">${lo ? money(lo.amount) : ""}</div></div>
      </div>
      <div class="grid-2" style="margin-top:14px">
        <div class="glass panel">
          <div class="panel-head"><h2>Daily spending</h2></div>
          <div class="chart-box"><canvas id="rep-daily"></canvas></div>
        </div>
        <div class="glass panel">
          <div class="panel-head"><h2>By category</h2></div>
          ${cats.length ? `<div class="table-wrap"><table>
            <thead><tr><th>Category</th><th class="num">Amount</th><th class="num">Share</th></tr></thead>
            <tbody>${cats.map(c => `<tr><td>${esc(c.category)}</td><td class="num">${money(c.amount)}</td><td class="num">${c.percent}%</td></tr>`).join("")}</tbody>
          </table></div>` : emptyState("i-inbox", "No expenses in this period.")}
        </div>
      </div>`;

    const c = chartColors();
    makeChart($("#rep-daily"), {
      type: "line",
      data: {
        labels: days.map(d => d.date.slice(5)),
        datasets: [{
          label: "Spent", data: days.map(d => d.amount), borderColor: "#e8a33d",
          backgroundColor: "rgba(232,163,61,.18)", fill: true, tension: .35, pointRadius: 0,
        }],
      },
      options: {
        maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } },
          y: { ticks: { color: c.text }, grid: { color: c.grid } },
        },
      },
    });
  }

  /* ---------- SpendWise AI ---------- */
  PAGES.insights = function (el, user) {
    const tips = S.insightsFor(user);
    const persona = S.personalityFor(user);
    const h = S.healthFor(user);
    const anomalies = S.anomaliesFor(user.id);
    const color = h.score >= 70 ? "#3ecfa3" : h.score >= 40 ? "#e8a33d" : "#e86a5e";
    el.innerHTML = `
      <div class="grid-2">
        <div class="glass panel">
          <div class="panel-head"><h2>Financial health score</h2></div>
          <div class="score-ring" style="background:conic-gradient(${color} ${h.score * 3.6}deg, rgba(255,255,255,.08) 0)">
            <div class="inner">${h.score}</div>
          </div>
          <p class="small muted" style="text-align:center">
            Budget adherence ${h.breakdown.budget_adherence}/40 · Savings ${h.breakdown.savings_rate}/40 · Consistency ${h.breakdown.logging_consistency}/20
          </p>
        </div>
        <div class="glass panel">
          <div class="panel-head"><h2>Spending personality</h2></div>
          <div class="persona">
            <div class="emoji">${S.icon("i-dna")}</div>
            <div>
              <div class="name">${esc(persona.label)}</div>
              <div class="muted small">${esc(persona.description)}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="glass panel">
        <div class="panel-head"><h2>Smart tips</h2><span class="muted small">Based on your real data</span></div>
        ${tips.map(t => `<div class="tip ${esc(t.level)}">${esc(t.text)}</div>`).join("")}
      </div>
      <div class="glass panel">
        <div class="panel-head"><h2>Unusual spending</h2></div>
        ${anomalies.length ? anomalies.map(a => `<div class="tip warning">${esc(a.text)}</div>`).join("")
          : emptyState("i-check", "No unusual spikes detected in the last 30 days.")}
      </div>`;
  };

  /* ---------- Categories ---------- */
  PAGES.categories = function (el, user) {
    const cats = S.userStore(user.id).categories.slice().sort((a, b) => a.name.localeCompare(b.name));
    el.innerHTML = `
      <div class="glass panel">
        <div class="panel-head"><h2>Add category</h2></div>
        <form id="cat-form" class="toolbar">
          <input name="name" placeholder="Category name" required maxlength="80" aria-label="Category name">
          <input name="color" type="color" value="#e8a33d" title="Colour" aria-label="Category colour">
          <button class="btn primary" type="submit">Add</button>
        </form>
        <p id="cat-msg" class="msg" role="alert" aria-live="polite"></p>
      </div>
      <div class="glass panel">
        <h2>Your categories</h2>
        ${cats.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Colour</th><th>Name</th><th></th></tr></thead>
          <tbody>${cats.map(c => `<tr>
            <td><span style="display:inline-block;width:18px;height:18px;border-radius:50%;background:${esc(c.color)}" aria-hidden="true"></span></td>
            <td>${esc(c.name)}</td>
            <td><button class="btn small-btn danger" data-catdel="${c.id}">Delete</button></td>
          </tr>`).join("")}</tbody></table></div>`
          : emptyState("i-tag", "No categories yet.")}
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

  /* ---------- Settings / Profile ---------- */
  PAGES.profile = function (el, user) {
    el.innerHTML = `
      <div class="grid-2">
        <div class="glass panel">
          <h2>Profile</h2>
          <form id="profile-form" class="auth-form">
            <label class="field"><span>Full name</span><input name="name" value="${esc(user.name)}" required maxlength="120"></label>
            <label class="field"><span>Email</span><input value="${esc(user.email)}" disabled></label>
            <label class="field"><span>Currency</span>
              <select name="currency">${S.CURRENCIES.map(c => `<option ${c === user.currency ? "selected" : ""}>${c}</option>`).join("")}</select>
            </label>
            <label class="field"><span>Monthly income</span><input name="monthly_income" type="number" step="0.01" min="0" value="${user.monthly_income}"></label>
            <label class="field"><span>Monthly budget</span><input name="monthly_budget" type="number" step="0.01" min="0" value="${user.monthly_budget}"></label>
            <button class="btn primary full" type="submit">Save profile</button>
            <p id="profile-msg" class="msg" role="alert" aria-live="polite"></p>
          </form>
        </div>
        <div class="glass panel">
          <h2>Change password</h2>
          <form id="pw-form" class="auth-form">
            <label class="field"><span>Current password</span><input name="current" type="password" required></label>
            <label class="field"><span>New password (min 8)</span><input name="next" type="password" minlength="8" required></label>
            <button class="btn primary full" type="submit">Update password</button>
            <p id="pw-msg" class="msg" role="alert" aria-live="polite"></p>
          </form>
          <h2 style="margin-top:22px">Data</h2>
          <p class="small muted">Your data is stored in this browser. Export a backup any time.</p>
          <button class="btn ghost" id="export-all">${S.icon("i-download")} Export transactions (CSV)</button>
        </div>
      </div>`;

    $("#profile-form", el).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const name = String(f.get("name")).trim();
      const income = Number(f.get("monthly_income") || 0);
      const budget = Number(f.get("monthly_budget") || 0);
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
      // Guard: the demo hash helper must be exported by app.js before we rely on it.
      if (typeof S.hashPassword !== "function") {
        return S.setMsg($("#pw-msg"), "Password changes are unavailable in this preview.");
      }
      const f = new FormData(e.target);
      const real = S.db.users.find(u => u.id === user.id);
      if (real.password_hash !== S.hashPassword(f.get("current"))) {
        return S.setMsg($("#pw-msg"), "Current password is incorrect");
      }
      real.password_hash = S.hashPassword(f.get("next"));
      S.saveDB(S.db);
      e.target.reset();
      S.setMsg($("#pw-msg"), "Password updated", true);
    });

    $("#export-all", el).addEventListener("click", () => downloadCsv(S.transactionsFor(user.id)));
  };

  window.SpendWisePages = PAGES;
})();