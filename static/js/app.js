/* SpendWise front end: core app shell, auth, routing, shared helpers.
   Runs fully in the browser (localStorage) so it works in the live preview.
   The Flask backend in /app remains for local use. */
(function () {
  "use strict";

  const DB_KEY = "spendwise_db_v1";
  const SESSION_KEY = "spendwise_session_v1";
  const THEME_KEY = "spendwise_theme";
  const SIDEBAR_KEY = "spendwise_sidebar";
  const PAGES = ["dashboard", "transactions", "budgets", "goals", "reports", "insights", "categories", "profile"];
  const DEFAULT_CATEGORIES = [
    ["Food & Groceries", "#3ecfa3"], ["Transportation", "#6fb8c9"], ["Shopping", "#e8837a"],
    ["Education", "#e8a33d"], ["Healthcare", "#5fb98a"], ["Entertainment", "#d9a0c4"],
    ["Bills & Utilities", "#8fb5d9"], ["Rent & Housing", "#c9b06f"], ["Travel", "#e88d5e"],
    ["Personal Care", "#b8a0d9"], ["Other Expenses", "#94a08f"],
  ];
  const PAYMENT_METHODS = ["Cash", "Credit Card", "Debit Card", "Bank Transfer", "Mobile Wallet", "Other"];
  const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY", "CAD", "AUD", "NGN", "BRL"];

  /* ---------- Storage ---------- */
  function loadDB() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore corrupt data */ }
    return { users: [], nextIds: { user: 1, tx: 1, cat: 1, budget: 1, goal: 1 }, data: {} };
  }
  function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

  const db = loadDB();
  let currentUser = null;
  let sessionUserId = Number(localStorage.getItem(SESSION_KEY)) || null;
  let currentRoute = "dashboard";
  let chartInstances = [];

  function nextId(kind) { const id = db.nextIds[kind]; db.nextIds[kind] += 1; return id; }
  function userStore(uid) {
    if (!db.data[uid]) db.data[uid] = { transactions: [], categories: [], budgets: [], goals: [] };
    return db.data[uid];
  }
  function findUser(id) { return db.users.find(u => u.id === id) || null; }

  /* ---------- Helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const todayISO = () => dateKey(new Date());

  /* Local-date key (YYYY-MM-DD). Never use toISOString() for day keys: it is UTC and can shift the day. */
  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function money(amount, currency) {
    const cur = currency || (currentUser && currentUser.currency) || "USD";
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 2 })
        .format(Number(amount) || 0);
    } catch (e) { return `${cur} ${round2(amount)}`; }
  }
  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
  }
  function toast(message, kind = "ok") {
    const el = document.createElement("div");
    el.className = `toast ${kind === "err" ? "err" : "ok"}`;
    el.textContent = message;
    $("#toast-stack").appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }
  function setMsg(el, text, ok = false) {
    el.textContent = text || "";
    el.classList.toggle("ok", !!ok);
  }
  function pageEl() { return $("#page"); }
  function destroyCharts() {
    chartInstances.forEach(c => { try { c.destroy(); } catch (e) { /* noop */ } });
    chartInstances = [];
  }
  function makeChart(canvas, config) {
    if (!window.Chart) return null;
    const c = new Chart(canvas, config);
    chartInstances.push(c);
    return c;
  }
  function chartColors() {
    const light = document.documentElement.dataset.theme === "light";
    return { text: light ? "#1d241c" : "#e6e2d4", grid: light ? "rgba(50,60,45,.12)" : "rgba(243,239,228,.08)" };
  }
  /* Icon helper: inline SVG from the sprite in index.html (no emoji in the UI). */
  function icon(name) {
    return `<svg class="ico-svg" aria-hidden="true"><use href="#${esc(name)}"></use></svg>`;
  }
  function emptyState(iconName, text) {
    return `<div class="empty"><div class="icon">${icon(iconName)}</div><div>${esc(text)}</div></div>`;
  }
  function confirmDialog(message) { return window.confirm(message); }

  /* ---------- Modal ---------- */
  function openModal(id) { $("#" + id).classList.remove("hidden"); }
  function closeModal(id) {
    const modal = $("#" + id);
    modal.classList.add("hidden");
    // Clear the stale submit handler so a closed form can never fire again.
    const form = modal.querySelector("form");
    if (form) form.onsubmit = null;
  }

  /* ---------- Business logic (uses the per-user store) ---------- */
  function categoriesFor(uid) { return userStore(uid).categories; }
  function ensureCategories(uid) {
    const store = userStore(uid);
    if (!store.categories.length) {
      store.categories = DEFAULT_CATEGORIES.map(([name, color]) => ({ id: nextId("cat"), name, color }));
    }
  }
  function transactionsFor(uid) { return userStore(uid).transactions; }

  function monthBounds(year, month) {
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    return { start: dateKey(start), end: dateKey(end) };
  }
  function inRange(iso, start, end) {
    if (start && iso < start) return false;
    if (end && iso > end) return false;
    return true;
  }
  function sumAmounts(list) { return round2(list.reduce((s, t) => s + Number(t.amount), 0)); }
  function expensesIn(uid, start, end) {
    return transactionsFor(uid).filter(t => t.type === "expense" && inRange(t.date, start, end));
  }
  function incomesIn(uid, start, end) {
    return transactionsFor(uid).filter(t => t.type === "income" && inRange(t.date, start, end));
  }
  function prevMonth(y, m) { return m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }; }

  function budgetStatus(uid) {
    const now = new Date();
    const { start, end } = monthBounds(now.getFullYear(), now.getMonth());
    const cat = {};
    expensesIn(uid, start, end).forEach(t => { cat[t.category] = (cat[t.category] || 0) + Number(t.amount); });
    const totalSpent = Object.values(cat).reduce((a, b) => a + b, 0);
    return userStore(uid).budgets.map(b => {
      const spent = b.category === "__total__" ? totalSpent : (cat[b.category] || 0);
      const pct = b.limit ? round2(spent / b.limit * 100) : 0;
      const status = pct >= 100 ? "exceeded" : pct >= 80 ? "warning" : "ok";
      return { ...b, spent: round2(spent), remaining: round2(b.limit - spent), percent: pct, status };
    });
  }

  function dashboardData(user) {
    const uid = user.id;
    const now = new Date();
    const today = todayISO();
    const dow = (now.getDay() + 6) % 7;
    const weekStartD = new Date(now); weekStartD.setDate(now.getDate() - dow);
    const weekStart = dateKey(weekStartD);
    const { start: mStart, end: mEnd } = monthBounds(now.getFullYear(), now.getMonth());
    const yStart = `${now.getFullYear()}-01-01`;

    const monthExp = expensesIn(uid, mStart, mEnd);
    const monthInc = incomesIn(uid, mStart, mEnd);
    const totalMonth = sumAmounts(monthExp);
    const incomeMonth = sumAmounts(monthInc);
    const byCat = {};
    monthExp.forEach(t => { byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount); });
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
    const budgetTotal = Number(user.monthly_budget) || 0;
    const goals = userStore(uid).goals;
    const goalTarget = goals.reduce((s, g) => s + g.target, 0);
    const goalSaved = goals.reduce((s, g) => s + g.saved, 0);
    const recent = transactionsFor(uid).slice().sort((a, b) =>
      (b.date > a.date ? 1 : b.date < a.date ? -1 : b.id - a.id)).slice(0, 8);

    return {
      today: sumAmounts(expensesIn(uid, today, today)),
      week: sumAmounts(expensesIn(uid, weekStart, today)),
      month: totalMonth,
      year: sumAmounts(expensesIn(uid, yStart, today)),
      income_month: incomeMonth,
      budget_total: budgetTotal,
      remaining_budget: budgetTotal ? round2(budgetTotal - totalMonth) : null,
      avg_daily: now.getDate() ? round2(totalMonth / now.getDate()) : 0,
      top_category: top ? { name: top[0], amount: round2(top[1]) } : null,
      recent,
      savings_rate: incomeMonth ? round2((incomeMonth - totalMonth) / incomeMonth * 100) : null,
      savings_progress: {
        target: round2(goalTarget), saved: round2(goalSaved),
        percent: goalTarget ? round2(Math.min(100, goalSaved / goalTarget * 100)) : 0,
      },
    };
  }

  function monthlySeries(uid, months = 6) {
    const out = [];
    const now = new Date();
    let y = now.getFullYear(), m = now.getMonth();
    for (let i = 0; i < months; i++) {
      const { start, end } = monthBounds(y, m);
      out.push({
        label: new Date(y, m, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" }),
        expense: sumAmounts(expensesIn(uid, start, end)),
        income: sumAmounts(incomesIn(uid, start, end)),
      });
      ({ y, m } = prevMonth(y, m));
    }
    return out.reverse();
  }
  function categoryBreakdown(uid, start, end) {
    const totals = {};
    expensesIn(uid, start, end).forEach(t => { totals[t.category] = (totals[t.category] || 0) + Number(t.amount); });
    const grand = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([category, amt]) => ({
      category, amount: round2(amt), percent: round2(amt / grand * 100),
    }));
  }
  function weeklySeries(uid, weeks = 8) {
    const out = [];
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;
    const thisMon = new Date(now); thisMon.setDate(now.getDate() - dow);
    for (let i = weeks - 1; i >= 0; i--) {
      const ws = new Date(thisMon); ws.setDate(thisMon.getDate() - i * 7);
      const we = new Date(ws); we.setDate(ws.getDate() + 6);
      out.push({ label: ws.toLocaleDateString(undefined, { day: "2-digit", month: "short" }),
        expense: sumAmounts(expensesIn(uid, dateKey(ws), dateKey(we))) });
    }
    return out;
  }
  function insightsFor(user) {
    const uid = user.id;
    const now = new Date();
    const { start: mStart, end: mEnd } = monthBounds(now.getFullYear(), now.getMonth());
    const p = prevMonth(now.getFullYear(), now.getMonth());
    const pb = monthBounds(p.y, p.m);
    const cur = {}, prev = {};
    expensesIn(uid, mStart, mEnd).forEach(t => { cur[t.category] = (cur[t.category] || 0) + Number(t.amount); });
    expensesIn(uid, pb.start, pb.end).forEach(t => { prev[t.category] = (prev[t.category] || 0) + Number(t.amount); });
    const totalCur = Object.values(cur).reduce((a, b) => a + b, 0);
    const totalPrev = Object.values(prev).reduce((a, b) => a + b, 0);
    if (!totalCur) return [{ level: "info", text: "Add a few expenses and SpendWise AI will start analysing your habits." }];
    const tips = [];
    Object.entries(cur).forEach(([cat, amt]) => {
      const pv = prev[cat] || 0;
      if (pv > 0 && amt > pv * 1.2) {
        tips.push({ level: "warning", text: `You spent ${Math.round((amt - pv) / pv * 100)}% more on ${cat} this month than last month.` });
      }
    });
    const [topCat, topAmt] = Object.entries(cur).sort((a, b) => b[1] - a[1])[0];
    const share = Math.round(topAmt / totalCur * 100);
    if (share >= 35) tips.push({ level: "info", text: `${topCat} makes up ${share}% of your spending this month. Look there first for savings.` });
    if (totalPrev && totalCur > totalPrev * 1.1) tips.push({ level: "warning", text: "Your total spending is higher than last month. Consider a weekly spending cap." });
    else if (totalPrev && totalCur < totalPrev * 0.9) tips.push({ level: "success", text: "Great job: your spending is lower than last month." });
    const income = sumAmounts(incomesIn(uid, mStart, mEnd));
    if (income > 0) {
      const rate = (income - totalCur) / income * 100;
      tips.push(rate < 10
        ? { level: "warning", text: "You are saving less than 10% of your income this month. Try trimming discretionary spending." }
        : { level: "success", text: `You are saving about ${Math.round(rate)}% of your income this month. Keep it up.` });
    } else {
      tips.push({ level: "info", text: "Record your income to get a savings-rate recommendation. Try saving 10% of your monthly income." });
    }
    ["Shopping", "Entertainment"].forEach(cat => {
      if ((cur[cat] || 0) > 0 && cur[cat] >= totalCur * 0.2) {
        tips.push({ level: "info", text: `${cat} is a large share of your spending. Reducing unnecessary ${cat.toLowerCase()} could free up cash.` });
      }
    });
    return tips;
  }
  function personalityFor(user) {
    const { start, end } = monthBounds(new Date().getFullYear(), new Date().getMonth());
    const rows = expensesIn(user.id, start, end);
    if (!rows.length) return { label: "Getting Started", description: "Record expenses to reveal your spending personality." };
    const totals = {};
    rows.forEach(t => { totals[t.category] = (totals[t.category] || 0) + Number(t.amount); });
    const [top, topAmt] = Object.entries(totals).sort((a, b) => b[1] - a[1])[0];
    const sum = Object.values(totals).reduce((a, b) => a + b, 0);
    const share = topAmt / sum;
    const labels = {
      "Food & Groceries": "The Home Chef", "Transportation": "The Commuter", "Shopping": "The Trend Seeker",
      "Education": "The Lifelong Learner", "Healthcare": "The Wellness Guardian",
      "Entertainment": "The Experience Collector", "Bills & Utilities": "The Steady Planner",
      "Rent & Housing": "The Home Builder", "Travel": "The Explorer", "Personal Care": "The Self-Care Champion",
    };
    const label = share >= 0.25 ? (labels[top] || "The Balanced Spender") : "The Balanced Spender";
    return { label, description: `Your largest share goes to ${top} (${Math.round(share * 100)}% this month).` };
  }
  function healthFor(user) {
    const { start, end } = monthBounds(new Date().getFullYear(), new Date().getMonth());
    const total = sumAmounts(expensesIn(user.id, start, end));
    const income = sumAmounts(incomesIn(user.id, start, end));
    const totalBudget = budgetStatus(user.id).find(b => b.category === "__total__");
    let adherence = 20;
    if (totalBudget) adherence = totalBudget.percent <= 100 ? 40 : Math.max(0, 40 - (totalBudget.percent - 100));
    let savings = 20;
    if (income > 0) savings = Math.min(40, Math.max(0, (income - total) / income * 100) * 2);
    const days = new Set(expensesIn(user.id, start, end).map(t => t.date)).size;
    const consistency = Math.min(20, days * 2);
    return { score: Math.round(adherence + savings + consistency), breakdown: {
      budget_adherence: Math.round(adherence), savings_rate: Math.round(savings), logging_consistency: Math.round(consistency) } };
  }
  function anomaliesFor(uid) {
    const now = new Date();
    const start = new Date(now); start.setDate(now.getDate() - 30);
    const rows = expensesIn(uid, dateKey(start), todayISO());
    if (rows.length < 5) return [];
    const perDay = {};
    rows.forEach(t => { perDay[t.date] = (perDay[t.date] || 0) + Number(t.amount); });
    const vals = Object.values(perDay);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Object.entries(perDay).filter(([, amt]) => avg > 0 && amt > avg * 2.5)
      .map(([d, amt]) => ({ date: d, amount: round2(amt),
        text: `Unusually high spending on ${fmtDate(d)}: ${money(amt)} vs an average of ${money(avg)} per active day.` }))
      .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  }
  function notificationsFor(uid) {
    const items = [];
    budgetStatus(uid).forEach(b => {
      if (b.status === "exceeded") items.push({ level: "danger", text: `Budget exceeded for ${b.category}.` });
      else if (b.status === "warning") items.push({ level: "warning", text: `${b.category} budget is at ${b.percent}%.` });
    });
    anomaliesFor(uid).forEach(a => items.push({ level: "warning", text: a.text }));
    userStore(uid).goals.forEach(g => {
      if (g.target > 0 && g.saved >= g.target) items.push({ level: "success", text: `Savings goal reached: ${g.name}!` });
    });
    return items;
  }

  /* Expose the shared API for page modules (pages.js). */
  window.SpendWise = {
    db, DB_KEY, saveDB, nextId, userStore, ensureCategories, categoriesFor, transactionsFor,
    expensesIn, incomesIn, monthBounds, sumAmounts, budgetStatus, dashboardData, monthlySeries,
    categoryBreakdown, weeklySeries, insightsFor, personalityFor, healthFor, anomaliesFor,
    notificationsFor, money, fmtDate, todayISO, dateKey, esc, round2, $, $$, toast, setMsg, pageEl,
    destroyCharts, makeChart, chartColors, emptyState, confirmDialog, openModal, closeModal,
    icon, hashPassword: (pw) => hashPassword(pw),
    PAYMENT_METHODS, CURRENCIES, DEFAULT_CATEGORIES,
    getUser: () => currentUser,
    refresh: () => { renderNotifBadge(); navigate(currentRoute, true); },
    updateUserHeader: () => { $("#user-name").textContent = currentUser ? currentUser.name : ""; },
    setUser(u) { currentUser = u; if (u) { sessionUserId = u.id; localStorage.setItem(SESSION_KEY, String(u.id)); } },
    persistUser() { const real = findUser(currentUser.id); if (real) Object.assign(real, currentUser); saveDB(db); },
  };

  /* ---------- Auth ---------- */
  function hashPassword(pw) {
    // Demo-only hash for the browser preview. The Flask backend uses werkzeug hashing.
    let h = 5381;
    for (let i = 0; i < pw.length; i++) h = ((h << 5) + h + pw.charCodeAt(i)) | 0;
    return "h" + (h >>> 0).toString(16);
  }
  function registerUser(name, email, password) {
    if (!name.trim()) throw new Error("Name is required");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Please enter a valid email address");
    if (password.length < 8) throw new Error("Password must be at least 8 characters");
    if (db.users.some(u => u.email === email.toLowerCase())) throw new Error("An account with this email already exists");
    const user = {
      id: nextId("user"), name: name.trim().slice(0, 120), email: email.toLowerCase(), role: db.users.length ? "user" : "admin",
      password_hash: hashPassword(password), currency: "USD", monthly_income: 0, monthly_budget: 0,
      reset_token: null, reset_expires: null, created_at: new Date().toISOString(), last_login: null,
    };
    db.users.push(user);
    userStore(user.id);
    ensureCategories(user.id);
    saveDB(db);
    return user;
  }
  function loginUser(email, password) {
    const user = db.users.find(u => u.email === email.toLowerCase());
    if (!user || user.password_hash !== hashPassword(password)) throw new Error("Invalid email or password");
    user.last_login = new Date().toISOString();
    saveDB(db);
    return user;
  }

  function showAuth() {
    $("#app-view").classList.add("hidden");
    $("#auth-view").classList.remove("hidden");
  }
  function showApp() {
    $("#auth-view").classList.add("hidden");
    $("#app-view").classList.remove("hidden");
  }
  function switchAuthTab(name) {
    $$(".tab").forEach(t => {
      const active = t.dataset.auth === name;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    ["login", "register", "forgot", "reset"].forEach(f => $("#" + f + "-form").classList.toggle("hidden", f !== name));
    setMsg($("#auth-msg"), "");
  }

  function bindAuth() {
    $$(".tab").forEach(t => t.addEventListener("click", () => switchAuthTab(t.dataset.auth)));

    $("#login-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const u = loginUser(f.get("email").trim(), f.get("password"));
        enterApp(u);
      } catch (err) { setMsg($("#auth-msg"), err.message); }
    });

    $("#register-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const u = registerUser(f.get("name"), f.get("email").trim(), f.get("password"));
        setMsg($("#auth-msg"), "Account created! Logging you in…", true);
        setTimeout(() => enterApp(u), 400);
      } catch (err) { setMsg($("#auth-msg"), err.message); }
    });

    $("#forgot-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = new FormData(e.target).get("email").trim().toLowerCase();
      const user = db.users.find(u => u.email === email);
      if (user) {
        // Demo: generate a token and show it on screen (a real app emails it).
        user.reset_token = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        user.reset_expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        saveDB(db);
        setMsg($("#auth-msg"), `Demo reset token: ${user.reset_token} (valid 30 minutes)`, true);
      } else {
        setMsg($("#auth-msg"), "If the email exists, a reset link has been generated.", true);
      }
      $("#reset-form").classList.remove("hidden");
    });

    $("#reset-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const user = db.users.find(u => u.reset_token === f.get("token").trim());
      if (!user || !user.reset_expires || new Date(user.reset_expires) < new Date()) {
        return setMsg($("#auth-msg"), "Reset link is invalid or expired");
      }
      if (f.get("password").length < 8) return setMsg($("#auth-msg"), "Password must be at least 8 characters");
      user.password_hash = hashPassword(f.get("password"));
      user.reset_token = null; user.reset_expires = null;
      saveDB(db);
      setMsg($("#auth-msg"), "Password updated. You can now log in.", true);
      switchAuthTab("login");
    });

    $("#logout-btn").addEventListener("click", () => {
      localStorage.removeItem(SESSION_KEY);
      sessionUserId = null; currentUser = null;
      destroyCharts();
      showAuth();
      switchAuthTab("login");
    });
  }

  function enterApp(user) {
    window.SpendWise.setUser(user);
    ensureCategories(user.id);
    saveDB(db);
    currentUser = user;
    window.SpendWise.updateUserHeader();
    $("#user-avatar").textContent = (user.name || "S").trim().charAt(0).toUpperCase();
    showApp();
    if (!location.hash) location.hash = "#dashboard";
    navigate(getRouteFromHash(), true);
    renderNotifBadge();
  }

  /* ---------- Shell: sidebar, theme, notifications, routing ---------- */
  function bindShell() {
    const sidebar = $("#sidebar");
    const app = $("#app-view");
    if (localStorage.getItem(SIDEBAR_KEY) === "collapsed") app.classList.add("collapsed");
    $("#collapse-btn").addEventListener("click", () => {
      app.classList.toggle("collapsed");
      localStorage.setItem(SIDEBAR_KEY, app.classList.contains("collapsed") ? "collapsed" : "open");
    });
    $("#menu-btn").addEventListener("click", () => {
      const open = sidebar.classList.toggle("open");
      $("#menu-btn").setAttribute("aria-expanded", String(open));
    });
    $("main").addEventListener("click", () => sidebar.classList.remove("open"));

    $("#theme-btn").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      applyTheme(next);
      if (currentUser) navigate(currentRoute, true);
    });

    $("#notif-btn").addEventListener("click", () => {
      const panel = $("#notif-panel");
      if (panel.classList.contains("hidden")) renderNotifPanel();
      panel.classList.toggle("hidden");
      $("#notif-btn").setAttribute("aria-expanded", String(!panel.classList.contains("hidden")));
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#notif-panel") && !e.target.closest("#notif-btn")) $("#notif-panel").classList.add("hidden");
    });

    $$("[data-close]").forEach(b => b.addEventListener("click", () => closeModal("tx-modal")));
    $("#tx-modal").addEventListener("click", (e) => { if (e.target.id === "tx-modal") closeModal("tx-modal"); });

    window.addEventListener("hashchange", () => {
      if (currentUser) navigate(getRouteFromHash(), false);
    });
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }

  function getRouteFromHash() {
    const r = (location.hash || "#dashboard").slice(1);
    return PAGES.includes(r) ? r : "dashboard";
  }

  function navigate(route, force) {
    if (!currentUser) return;
    if (!PAGES.includes(route)) route = "dashboard";
    if (!force && route === currentRoute && pageEl().childElementCount) return;
    currentRoute = route;
    if (location.hash.slice(1) !== route) history.replaceState(null, "", "#" + route);
    $$(".nav-link").forEach(a => a.classList.toggle("active", a.dataset.route === route));
    const titles = { dashboard: "Dashboard", transactions: "Transactions", budgets: "Budgets", goals: "Savings Goals",
      reports: "Reports", insights: "SpendWise AI", categories: "Categories", profile: "Profile" };
    document.title = `${titles[route]} · SpendWise`;
    $("#page-title").textContent = titles[route];
    destroyCharts();
    const renderer = window.SpendWisePages && window.SpendWisePages[route];
    if (renderer) renderer(pageEl(), currentUser);
    else pageEl().innerHTML = emptyState("i-alert", "This page is not available.");
    renderNotifBadge();
  }

  function renderNotifBadge() {
    if (!currentUser) return;
    const count = notificationsFor(currentUser.id).length;
    const badge = $("#notif-count");
    badge.textContent = count;
    badge.classList.toggle("hidden", count === 0);
  }
  function renderNotifPanel() {
    const items = currentUser ? notificationsFor(currentUser.id) : [];
    $("#notif-panel").innerHTML = items.length
      ? items.map(i => `<div class="notif-item ${esc(i.level)}">${esc(i.text)}</div>`).join("")
      : `<div class="muted small">You're all caught up.</div>`;
  }
  function notificationsFor(uid) { return window.SpendWise.notificationsFor(uid); }

  /* ---------- Boot ---------- */
  function boot() {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme) applyTheme(savedTheme);
    bindAuth();
    bindShell();
    const user = sessionUserId ? findUser(sessionUserId) : null;
    if (user) {
      enterApp(user);
    } else {
      showAuth();
      switchAuthTab("login");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();