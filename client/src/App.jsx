import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Boxes,
  CircleDollarSign,
  ClipboardList,
  Download,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Users,
  X,
} from "lucide-react";
import { api, send } from "./api.js";

const navigation = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Products", icon: Package },
  { label: "Categories", icon: Boxes },
  { label: "Customers", icon: Users, admin: true },
  { label: "Stock", icon: Activity },
  { label: "Sales", icon: ShoppingBag },
  { label: "Payments", icon: CircleDollarSign },
  { label: "Reports", icon: ClipboardList },
  { label: "Team & access", icon: ShieldCheck, admin: true },
];
const money = (value) =>
  `$${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (value) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const initials = (name) =>
  name
    ?.split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "SM";
const cap = (value) =>
  value
    ?.toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("stockroom.user"));
    } catch {
      return null;
    }
  });
  const [page, setPage] = useState("Overview");
  const [data, setData] = useState({});
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const searchRef = useRef(null);
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem("stockroom.theme") === "dark",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const paths = [
        "/dashboard",
        "/products",
        "/categories",
        "/customers",
        "/stock",
        "/sales",
        "/payments",
        "/notifications",
      ];
      if (user.role === "ADMIN") paths.push("/users");
      const results = await Promise.all(paths.map((path) => api(path)));
      const next = Object.fromEntries(
        paths.map((path, i) => [path.slice(1), results[i]]),
      );
      setData(next);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [user]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const navigate = (event) => setPage(event.detail);
    window.addEventListener("stockroom:navigate", navigate);
    return () => window.removeEventListener("stockroom:navigate", navigate);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("stockroom.theme", darkMode ? "dark" : "light");
  }, [darkMode]);
  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const logout = () => {
    localStorage.removeItem("stockroom.token");
    localStorage.removeItem("stockroom.user");
    setUser(null);
    setData({});
  };
  const act = async (path, method, body) => {
    try {
      await send(path, method, body);
      setModal(null);
      setNotice("Changes saved successfully.");
      await load();
      window.setTimeout(() => setNotice(""), 3500);
    } catch (e) {
      setError(e.message);
    }
  };
  const visibleNav = navigation.filter(
    (item) => !item.admin || user?.role === "ADMIN",
  );
  const roleLabel = cap(user?.role);
  const suggestions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    const found = [];
    const add = (items, pageName, Icon, getLabel, getDetail, matches) => {
      for (const item of items || []) {
        if (found.length >= 8) return;
        if (
          matches(item).some((value) =>
            String(value ?? "")
              .toLowerCase()
              .includes(query),
          )
        ) {
          found.push({
            id: `${pageName}-${item.id}`,
            page: pageName,
            Icon,
            label: getLabel(item),
            detail: getDetail(item),
          });
        }
        if (found.length >= 8) return;
      }
    };
    add(
      data.products,
      "Products",
      Package,
      (p) => p.name,
      (p) => p.sku,
      (p) => [p.name, p.sku, p.category?.name],
    );
    add(
      data.categories,
      "Categories",
      Boxes,
      (c) => c.name,
      () => "Category",
      (c) => [c.name],
    );
    if (user?.role === "ADMIN")
      add(
        data.customers,
        "Customers",
        Users,
        (c) => c.name,
        (c) => c.email || c.phone || "Customer",
        (c) => [c.name, c.email, c.phone],
      );
    add(
      data.sales,
      "Sales",
      ShoppingBag,
      (s) => s.number,
      (s) => s.customer?.name || "Walk-in customer",
      (s) => [s.number, s.customer?.name, s.status],
    );
    add(
      data.stock,
      "Stock",
      Activity,
      (m) => m.product?.name || "Stock movement",
      (m) =>
        `${m.type === "IN" ? "Stock in" : "Stock out"} · ${m.quantity} units`,
      (m) => [m.product?.name, m.note, m.type],
    );
    add(
      data.payments,
      "Payments",
      CircleDollarSign,
      (p) => p.sale?.number || "Payment",
      (p) => `${cap(p.method)} · ${money(p.amount)}`,
      (p) => [p.sale?.number, p.method, p.reference],
    );
    if (user?.role === "ADMIN")
      add(
        data.users,
        "Team & access",
        ShieldCheck,
        (u) => u.name,
        (u) => `${u.email} · ${cap(u.role)}`,
        (u) => [u.name, u.email, u.role],
      );
    return found.slice(0, 8);
  }, [data, search, user?.role]);
  const chooseSuggestion = (suggestion) => {
    setPage(suggestion.page);
    setSearch(suggestion.label);
    setSearchOpen(false);
    setActiveSuggestion(0);
    setMobileNav(false);
  };

  if (!user)
    return (
      <Login
        onLogin={setUser}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((value) => !value)}
      />
    );

  return (
    <div className="app-shell">
      {mobileNav && (
        <button
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <Boxes size={20} />
          </div>
          <span>stockroom</span>
          <button
            className="icon-button mobile-close"
            onClick={() => setMobileNav(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace-switch" aria-label="Current workspace">
          <span className="workspace-avatar">N</span>
          <span className="workspace-copy">
            <b>Northstar Goods</b>
            <small>Business workspace</small>
          </span>
          <span className="workspace-current">Current</span>
        </div>
        <div className="nav-list">
          {visibleNav.map((item) => (
            <button
              key={item.label}
              onClick={() => {
                setPage(item.label);
                setMobileNav(false);
              }}
              className={`nav-item ${page === item.label ? "active" : ""}`}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
              {item.label === "Stock" &&
                (data.stock || []).filter((x) => x.type === "OUT").length >
                  0 && (
                  <span className="nav-count">
                    {(data.notifications || []).length}
                  </span>
                )}
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <button className="profile-row" onClick={logout}>
            <span className="avatar">{initials(user.name)}</span>
            <span className="profile-info">
              <b>{user.name}</b>
              <small>{user.email}</small>
            </span>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={20} />
            </button>
            <span className="crumb-muted">Workspace</span>
            <span className="crumb-divider">/</span>
            <span className="crumb-current">{page}</span>
          </div>
          <div className="topbar-right">
            <div className="search-control">
              <label className="top-search">
                <Search size={16} />
                <input
                  ref={searchRef}
                  role="combobox"
                  aria-label="Search inventory"
                  aria-autocomplete="list"
                  aria-expanded={searchOpen && Boolean(search.trim())}
                  aria-controls="search-suggestions"
                  aria-activedescendant={
                    searchOpen && suggestions[activeSuggestion]
                      ? `search-option-${activeSuggestion}`
                      : undefined
                  }
                  value={search}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() =>
                    window.setTimeout(() => setSearchOpen(false), 120)
                  }
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setActiveSuggestion(0);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" && suggestions.length) {
                      event.preventDefault();
                      setActiveSuggestion(
                        (index) => (index + 1) % suggestions.length,
                      );
                    }
                    if (event.key === "ArrowUp" && suggestions.length) {
                      event.preventDefault();
                      setActiveSuggestion(
                        (index) =>
                          (index - 1 + suggestions.length) % suggestions.length,
                      );
                    }
                    if (
                      event.key === "Enter" &&
                      searchOpen &&
                      suggestions[activeSuggestion]
                    ) {
                      event.preventDefault();
                      chooseSuggestion(suggestions[activeSuggestion]);
                    }
                    if (event.key === "Escape") setSearchOpen(false);
                  }}
                  placeholder="Search products, sales…"
                />
                <kbd>⌘ K</kbd>
              </label>
              {searchOpen && search.trim() && (
                <div
                  className="search-suggestions"
                  id="search-suggestions"
                  role="listbox"
                  aria-label="Search suggestions"
                >
                  {suggestions.length ? (
                    suggestions.map((suggestion, index) => (
                      <button
                        id={`search-option-${index}`}
                        className={`suggestion-option ${activeSuggestion === index ? "active" : ""}`}
                        key={suggestion.id}
                        role="option"
                        aria-selected={activeSuggestion === index}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveSuggestion(index)}
                        onClick={() => chooseSuggestion(suggestion)}
                      >
                        <span className="suggestion-icon">
                          <suggestion.Icon size={16} />
                        </span>
                        <span className="suggestion-copy">
                          <b>{suggestion.label}</b>
                          <small>{suggestion.detail}</small>
                        </span>
                        <span className="suggestion-page">
                          {suggestion.page}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="suggestion-empty">
                      No matching records found.
                    </div>
                  )}
                </div>
              )}
            </div>
            <button
              className="icon-button notif-button"
              title={`${(data.notifications || []).length} low stock notifications`}
              onClick={() => setPage("Stock")}
            >
              <Bell size={18} />
              {(data.notifications || []).length > 0 && <i />}
            </button>
            <span className="top-divider" />
            <button
              className="icon-button theme-toggle"
              aria-label={
                darkMode ? "Switch to light mode" : "Switch to dark mode"
              }
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setDarkMode((value) => !value)}
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <span className="top-avatar">{initials(user.name)}</span>
          </div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {page === "Overview"
                  ? new Date()
                      .toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      })
                      .toUpperCase()
                  : `${roleLabel} WORKSPACE`}
              </div>
              <h1>
                {page === "Overview"
                  ? `Good morning, ${user.name.split(" ")[0]}`
                  : page}
              </h1>
              <p>
                {page === "Overview"
                  ? "Here’s what’s happening with your store today."
                  : pageDescription(page)}
              </p>
            </div>
            <div className="heading-actions">
              <span className="role-pill">
                <span /> {roleLabel} access
              </span>
              {[
                "Products",
                "Categories",
                "Customers",
                "Stock",
                "Sales",
              ].includes(page) &&
                (page === "Customers"
                  ? user.role === "ADMIN"
                  : ["ADMIN", "VENDOR"].includes(user.role)) && (
                  <button
                    className="button primary"
                    onClick={() => setModal({ type: page.toLowerCase() })}
                  >
                    <Plus size={16} /> Add{" "}
                    {page === "Stock"
                      ? "movement"
                      : page === "Sales"
                        ? "sale"
                        : page.slice(0, -1)}
                  </button>
                )}
              {page === "Team & access" && user.role === "ADMIN" && (
                <button
                  className="button primary"
                  onClick={() => setModal({ type: "team" })}
                >
                  <Plus size={16} /> Add member
                </button>
              )}
            </div>
          </div>
          {notice && (
            <div className="toast success">
              <span className="toast-check">✓</span>
              {notice}
              <button onClick={() => setNotice("")}>
                <X size={15} />
              </button>
            </div>
          )}
          {error && (
            <div className="toast error">
              <span>{error}</span>
              <button onClick={() => setError("")}>
                <X size={15} />
              </button>
            </div>
          )}
          {busy && !data.dashboard ? (
            <div className="loading">
              <span className="spinner" /> Loading your workspace…
            </div>
          ) : (
            <Page
              page={page}
              data={data}
              search={search}
              user={user}
              onAction={(path, method, body) => act(path, method, body)}
              onModal={setModal}
              onRefresh={load}
            />
          )}
          <footer className="page-footer">
            <span>© 2025 Stockroom, Inc.</span>
            <span>
              All systems operational <i className="status-dot" />
            </span>
          </footer>
        </div>
      </main>
      {modal && (
        <Modal
          modal={modal}
          data={data}
          onClose={() => setModal(null)}
          onSubmit={(path, method, body) => act(path, method, body)}
        />
      )}
    </div>
  );
}

function Login({ onLogin, darkMode, onToggleTheme }) {
  const [email, setEmail] = useState("admin@stockroom.dev");
  const [password, setPassword] = useState("Stockroom123!");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await send("/auth/login", "POST", { email, password });
      localStorage.setItem("stockroom.token", result.token);
      localStorage.setItem("stockroom.user", JSON.stringify(result.user));
      onLogin(result.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <main className="login-page">
      <button
        className="icon-button theme-toggle login-theme-toggle"
        aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        onClick={onToggleTheme}
      >
        {darkMode ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <div className="login-brand">
        <div className="brand-mark">
          <Boxes size={20} />
        </div>
        <span>stockroom</span>
      </div>
      <section className="login-card">
        <div className="login-icon">
          <Boxes size={22} />
        </div>
        <h1>Welcome back</h1>
        <p>Sign in to your inventory workspace.</p>
        <form onSubmit={submit} className="login-form">
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          {error && <div className="inline-error">{error}</div>}
          <button className="button primary login-submit" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"} <ArrowUpRight size={16} />
          </button>
        </form>
        <div className="demo-note">
          <ShieldCheck size={15} />
          <span>
            Demo access
            <br />
            <b>admin@stockroom.dev</b> · stockroom123
          </span>
        </div>
      </section>
      <span className="login-foot">Secure inventory management · v1.0</span>
    </main>
  );
}

function Page({ page, data, search, user, onAction, onModal, onRefresh }) {
  const d = data.dashboard || {};
  const query = search.trim().toLowerCase();
  const match = (item) =>
    !query || JSON.stringify(item).toLowerCase().includes(query);
  if (page === "Overview") return <Dashboard dashboard={d} data={data} />;
  if (page === "Products")
    return (
      <Products
        products={(data.products || []).filter(match)}
        onAction={onAction}
        onModal={onModal}
      />
    );
  if (page === "Categories")
    return (
      <Categories
        categories={(data.categories || []).filter(match)}
        products={data.products || []}
        onAction={onAction}
        onModal={onModal}
      />
    );
  if (page === "Customers")
    return (
      <Customers
        customers={(data.customers || []).filter(match)}
        onAction={onAction}
        onModal={onModal}
        canManage={user.role === "ADMIN"}
      />
    );
  if (page === "Stock")
    return (
      <Stock
        stock={(data.stock || []).filter(match)}
        products={data.products || []}
        notifications={data.notifications || []}
        onModal={onModal}
      />
    );
  if (page === "Sales")
    return <Sales sales={(data.sales || []).filter(match)} onModal={onModal} />;
  if (page === "Payments")
    return <Payments payments={(data.payments || []).filter(match)} />;
  if (page === "Reports") return <Reports dashboard={d} data={data} />;
  if (page === "Team & access")
    return (
      <Team
        users={(data.users || []).filter(match)}
        onAction={onAction}
        onModal={onModal}
      />
    );
  return (
    <div className="empty-state">
      <Boxes size={30} />
      <h2>Coming soon</h2>
      <p>This workspace section is ready for your next step.</p>
    </div>
  );
}

function Dashboard({ dashboard: d, data }) {
  const stock = d.lowStock || [];
  const sales = d.recentSales || [];
  const max = Math.max(...stock.map((p) => p.stock), 1);
  return (
    <>
      <section className="metrics-grid">
        <Metric
          icon={Package}
          label="Total products"
          value={(d.products || 0).toLocaleString()}
          change="Active in catalog"
          tone="blue"
        />
        <Metric
          icon={CircleDollarSign}
          label="Total revenue"
          value={money(d.revenue)}
          change="From paid sales"
          tone="purple"
        />
        <Metric
          icon={ShoppingBag}
          label="Orders this period"
          value={(d.sales || 0).toLocaleString()}
          change="All recorded sales"
          tone="green"
        />
        <Metric
          icon={ArrowDownLeft}
          label="Low stock items"
          value={(data.notifications || []).length}
          change="Needs your attention"
          tone="amber"
        />
      </section>
      <section className="dashboard-grid">
        <article className="panel inventory-panel">
          <PanelHead
            title="Inventory health"
            detail="Stock on hand by product"
            action="View products"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("open-page", { detail: "Products" }),
              )
            }
          />
          <div className="inventory-summary">
            <div>
              <span className="big-number">
                {stock.reduce((total, p) => total + p.stock, 0)}
              </span>
              <span className="inventory-unit">units tracked</span>
            </div>
            <span className="summary-badge">
              <span /> {stock.filter((p) => p.stock > p.lowStockAt).length}{" "}
              products healthy
            </span>
          </div>
          <div className="bar-chart">
            {stock.slice(0, 6).map((product, index) => (
              <div className="bar-row" key={product.id}>
                <span className="bar-label">{product.name}</span>
                <div className="bar-track">
                  <span
                    className={
                      product.stock <= product.lowStockAt
                        ? "bar-fill low"
                        : "bar-fill"
                    }
                    style={{
                      width: `${Math.max((product.stock / max) * 100, 4)}%`,
                      animationDelay: `${index * 70}ms`,
                    }}
                  />
                </div>
                <b>{product.stock}</b>
              </div>
            ))}
          </div>
          <div className="chart-axis">
            <span>0</span>
            <span>Items in stock</span>
            <span>{max} units</span>
          </div>
        </article>
        <article className="panel sales-panel">
          <PanelHead
            title="Recent sales"
            detail="Your latest transactions"
            action="All sales"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("open-page", { detail: "Sales" }),
              )
            }
          />
          <div className="sales-list">
            {sales.slice(0, 5).map((s) => (
              <div className="sale-row" key={s.id}>
                <span className="sale-icon">
                  <ShoppingBag size={16} />
                </span>
                <div className="sale-copy">
                  <b>{s.number}</b>
                  <small>
                    {s.customer?.name || "Walk-in customer"} ·{" "}
                    {date(s.createdAt)}
                  </small>
                </div>
                <div className="sale-value">
                  <b>{money(s.total)}</b>
                  <Status value={s.status} />
                </div>
              </div>
            ))}
          </div>
          {sales.length === 0 && (
            <Empty
              title="No sales yet"
              detail="Completed sales will show up here."
            />
          )}
        </article>
      </section>
      <section className="bottom-grid">
        <article className="panel low-panel">
          <PanelHead
            title="Needs attention"
            detail="Products approaching their reorder point"
            action="Manage stock"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("open-page", { detail: "Stock" }),
              )
            }
          />
          <div className="low-list">
            {stock
              .filter((p) => p.stock <= p.lowStockAt)
              .slice(0, 4)
              .map((p) => (
                <div className="low-row" key={p.id}>
                  <span className="low-product-icon">
                    <Package size={16} />
                  </span>
                  <span className="low-name">
                    <b>{p.name}</b>
                    <small>
                      {p.category?.name || "Uncategorized"} · SKU {p.sku}
                    </small>
                  </span>
                  <span className={`stock-level ${p.stock === 0 ? "out" : ""}`}>
                    <b>{p.stock}</b>
                    <small>
                      {p.stock === 0 ? "Out of stock" : "Remaining"}
                    </small>
                  </span>
                  <span className="reorder-tag">Reorder at {p.lowStockAt}</span>
                </div>
              ))}
          </div>
          {stock.filter((p) => p.stock <= p.lowStockAt).length === 0 && (
            <Empty
              title="Everything is stocked"
              detail="No products are below their reorder point."
            />
          )}
        </article>
        <article className="panel activity-panel">
          <PanelHead
            title="Stock activity"
            detail="Latest inventory movements"
          />
          <div className="activity-list">
            {(d.movements || []).slice(0, 5).map((m) => (
              <div className="activity-row" key={m.id}>
                <span className={`activity-icon ${m.type.toLowerCase()}`}>
                  {m.type === "IN" ? (
                    <ArrowDownLeft size={15} />
                  ) : (
                    <ArrowUpRight size={15} />
                  )}
                </span>
                <div>
                  <b>{m.product.name}</b>
                  <small>
                    {m.type === "IN" ? "Stock received" : "Stock removed"} ·{" "}
                    {date(m.createdAt)}
                  </small>
                </div>
                <strong className={m.type === "IN" ? "positive" : ""}>
                  {m.type === "IN" ? "+" : "−"}
                  {m.quantity}
                </strong>
              </div>
            ))}
          </div>
          {(d.movements || []).length === 0 && (
            <Empty
              title="No activity"
              detail="Stock changes will appear here."
            />
          )}
        </article>
      </section>
    </>
  );
}

function Metric({ icon: Icon, label, value, change, tone }) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon ${tone}`}>
          <Icon size={17} />
        </span>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-caption">
        <span className="caption-dot" /> {change}
      </div>
    </article>
  );
}
function PanelHead({ title, detail, action, onClick }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      {action && (
        <button className="text-button" onClick={onClick}>
          {action} <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  );
}
function Status({ value }) {
  return <span className={`status ${value?.toLowerCase()}`}>{cap(value)}</span>;
}
function Empty({ title, detail }) {
  return (
    <div className="table-empty">
      <span className="empty-icon">
        <Package size={18} />
      </span>
      <b>{title}</b>
      <small>{detail}</small>
    </div>
  );
}
function Table({ columns, rows, empty = "Nothing to show yet." }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row, index) => (
              <tr key={row.key || index}>
                {row.cells.map((cell, i) => (
                  <td key={i}>{cell}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length}>
                <Empty title="No records found" detail={empty} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Products({ products, onAction, onModal }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Product catalog"
        detail={`${products.length} products in your workspace`}
      />
      <Table
        columns={[
          "Product",
          "SKU",
          "Category",
          "Price",
          "In stock",
          "Status",
          "",
        ]}
        rows={products.map((p) => ({
          key: p.id,
          cells: [
            <span className="table-product">
              <span className="product-thumb">
                <Package size={17} />
              </span>
              <span>
                <b>{p.name}</b>
                <small>{p.description || "Inventory item"}</small>
              </span>
            </span>,
            <code>{p.sku}</code>,
            p.category?.name || "Uncategorized",
            money(p.price),
            <b>{p.stock}</b>,
            <span
              className={`stock-status ${p.stock === 0 ? "zero" : p.stock <= p.lowStockAt ? "warning" : "healthy"}`}
            >
              <i />
              {p.stock === 0
                ? "Out of stock"
                : p.stock <= p.lowStockAt
                  ? "Low stock"
                  : "In stock"}
            </span>,
            <RowMenu
              onEdit={() => onModal({ type: "edit-product", item: p })}
              onDelete={() => onAction(`/products/${p.id}`, "DELETE")}
            />,
          ],
        }))}
        empty="Add your first product to track stock and sales."
      />
    </section>
  );
}
function Categories({ categories, products, onAction, onModal }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Product categories"
        detail="Organize and filter your catalog"
      />
      <Table
        columns={["Category", "Products", "Updated", ""]}
        rows={categories.map((c) => ({
          key: c.id,
          cells: [
            <span className="category-cell">
              <span className="category-icon">
                <Boxes size={17} />
              </span>
              <b>{c.name}</b>
            </span>,
            <span className="count-pill">
              {products.filter((p) => p.categoryId === c.id).length} products
            </span>,
            date(c.createdAt),
            <RowMenu
              onEdit={() => onModal({ type: "edit-category", item: c })}
              onDelete={() => onAction(`/categories/${c.id}`, "DELETE")}
            />,
          ],
        }))}
        empty="Create a category to organize your products."
      />
    </section>
  );
}
function Customers({ customers, onAction, onModal, canManage }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Customer directory"
        detail={`${customers.length} customers recorded`}
      />
      <Table
        columns={[
          "Customer",
          "Email",
          "Phone",
          "Joined",
          ...(canManage ? [""] : []),
        ]}
        rows={customers.map((c) => ({
          key: c.id,
          cells: [
            <span className="person-cell">
              <span className="avatar soft">{initials(c.name)}</span>
              <b>{c.name}</b>
            </span>,
            c.email || "—",
            c.phone || "—",
            date(c.createdAt),
            ...(canManage
              ? [
                  <RowMenu
                    onEdit={() => onModal({ type: "edit-customer", item: c })}
                    onDelete={() => onAction(`/customers/${c.id}`, "DELETE")}
                  />,
                ]
              : []),
          ],
        }))}
        empty="Add a customer while recording your first sale."
      />
    </section>
  );
}
function Stock({ stock, products, notifications, onModal }) {
  return (
    <>
      <section className="stock-alert panel">
        <span className="alert-mark">
          <Bell size={18} />
        </span>
        <div>
          <b>
            {notifications.length
              ? `${notifications.length} products need a stock check`
              : "Stock levels look good"}
          </b>
          <p>
            {notifications.length
              ? notifications
                  .slice(0, 2)
                  .map((n) => n.message)
                  .join("  ·  ")
              : "You will see low stock alerts here when products reach their reorder point."}
          </p>
        </div>
      </section>
      <section className="panel data-panel">
        <PanelHead
          title="Movement history"
          detail="Every recorded stock adjustment"
        />
        <Table
          columns={[
            "Product",
            "Movement",
            "Quantity",
            "Note",
            "Recorded by",
            "Date",
          ]}
          rows={stock.map((m) => ({
            key: m.id,
            cells: [
              <b>{m.product.name}</b>,
              <span className={`movement-type ${m.type.toLowerCase()}`}>
                {m.type === "IN" ? (
                  <ArrowDownLeft size={14} />
                ) : (
                  <ArrowUpRight size={14} />
                )}{" "}
                Stock {m.type === "IN" ? "in" : "out"}
              </span>,
              <b>
                {m.type === "IN" ? "+" : "−"}
                {m.quantity}
              </b>,
              m.note || "—",
              m.actor?.name || "You",
              date(m.createdAt),
            ],
          }))}
          empty="Record a stock-in or stock-out movement to get started."
        />
      </section>
    </>
  );
}
function Sales({ sales }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Sales transactions"
        detail={`${sales.length} transactions`}
      />
      <Table
        columns={["Sale", "Customer", "Items", "Date", "Total", "Status"]}
        rows={sales.map((s) => ({
          key: s.id,
          cells: [
            <code>{s.number}</code>,
            s.customer?.name || "Walk-in customer",
            s.items.reduce((n, i) => n + i.quantity, 0),
            date(s.createdAt),
            <b>{money(s.total)}</b>,
            <Status value={s.status} />,
          ],
        }))}
        empty="Completed sales will appear here."
      />
    </section>
  );
}
function Payments({ payments }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Payment ledger"
        detail={`${payments.length} payment records`}
      />
      <Table
        columns={["Sale", "Customer", "Method", "Reference", "Amount", "Date"]}
        rows={payments.map((p) => ({
          key: p.id,
          cells: [
            <code>{p.sale.number}</code>,
            p.sale.customer?.name || "Walk-in customer",
            cap(p.method),
            p.reference || "—",
            <b>{money(p.amount)}</b>,
            date(p.createdAt),
          ],
        }))}
        empty="Payments are added automatically when a sale is completed."
      />
    </section>
  );
}
function Reports({ dashboard: d, data }) {
  return (
    <>
      <section className="metrics-grid report-metrics">
        <Metric
          icon={CircleDollarSign}
          label="Recognized revenue"
          value={money(d.revenue)}
          change="Paid transactions"
          tone="purple"
        />
        <Metric
          icon={ShoppingBag}
          label="Sales recorded"
          value={d.sales || 0}
          change="Across your workspace"
          tone="green"
        />
        <Metric
          icon={Package}
          label="Products tracked"
          value={d.products || 0}
          change="Active catalog items"
          tone="blue"
        />
      </section>
      <section className="panel report-card">
        <div className="report-art">
          <div className="report-chart">
            <span style={{ height: "35%" }} />
            <span style={{ height: "48%" }} />
            <span style={{ height: "41%" }} />
            <span style={{ height: "62%" }} />
            <span style={{ height: "55%" }} />
            <span style={{ height: "78%" }} />
            <span style={{ height: "94%" }} />
          </div>
        </div>
        <div className="report-copy">
          <span className="eyebrow">SALES REPORT</span>
          <h2>Take your numbers with you.</h2>
          <p>
            Download sales records with dates, customers, status, and totals.
            Choose a spreadsheet format for analysis or a PDF for sharing.
          </p>
          <div className="export-actions">
            <button
              className="button primary"
              onClick={() =>
                download("/reports/sales.xlsx", "stockroom-sales.xlsx")
              }
            >
              <Download size={15} /> Excel
            </button>
            <button
              className="button"
              onClick={() =>
                download("/reports/sales.csv", "stockroom-sales.csv")
              }
            >
              CSV
            </button>
            <button
              className="button"
              onClick={() =>
                download("/reports/sales.pdf", "stockroom-sales.pdf")
              }
            >
              PDF
            </button>
          </div>
        </div>
      </section>
      <section className="panel report-note">
        <span className="metric-icon green">
          <ShieldCheck size={18} />
        </span>
        <div>
          <b>Data you can trust</b>
          <p>
            Sales, payments, and stock movements are saved together with a
            timestamp and the team member who recorded them.
          </p>
        </div>
      </section>
    </>
  );
}
function Team({ users, onAction }) {
  return (
    <section className="panel data-panel">
      <PanelHead
        title="Team members"
        detail="Manage workspace roles and sign-in access"
      />
      <Table
        columns={["Member", "Role", "Status", "Joined", ""]}
        rows={users.map((u) => ({
          key: u.id,
          cells: [
            <span className="person-cell">
              <span className="avatar soft">{initials(u.name)}</span>
              <span>
                <b>{u.name}</b>
                <small>{u.email}</small>
              </span>
            </span>,
            <span className="role-chip">{cap(u.role)}</span>,
            <span className={`stock-status ${u.active ? "healthy" : "zero"}`}>
              <i />
              {u.active ? "Active" : "Disabled"}
            </span>,
            date(u.createdAt),
            <button
              className="button tiny"
              onClick={() =>
                onAction(`/users/${u.id}`, "PATCH", { active: !u.active })
              }
            >
              {u.active ? "Disable" : "Enable"}
            </button>,
          ],
        }))}
        empty="No team members found."
      />
    </section>
  );
}

function RowMenu({ onEdit, onDelete }) {
  return (
    <div className="row-actions">
      {onEdit && (
        <button className="button tiny" onClick={onEdit}>
          Edit
        </button>
      )}
      {onDelete && (
        <button
          className="button tiny danger-quiet"
          onClick={() => window.confirm("Remove this item?") && onDelete()}
        >
          Remove
        </button>
      )}
    </div>
  );
}
function Modal({ modal, data, onClose, onSubmit }) {
  const item = modal.item;
  const [form, setForm] = useState(item || {});
  const [error, setError] = useState("");
  const set = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));
  let title = "Add product";
  let path = "/products";
  let method = "POST";
  let fields = [];
  if (modal.type === "edit-product" || modal.type === "products") {
    const edit = modal.type === "edit-product";
    title = edit ? "Edit product" : "Add product";
    path = edit ? `/products/${item.id}` : "/products";
    method = edit ? "PATCH" : "POST";
    fields = [
      ["name", "Product name", "text"],
      ["sku", "SKU", "text"],
      ["categoryId", "Category", "category-select"],
      ["price", "Unit price", "number"],
      ["cost", "Unit cost", "number"],
      ...(!edit ? [["stock", "Opening stock", "number"]] : []),
      ["lowStockAt", "Low stock alert at", "number"],
    ];
  }
  if (modal.type === "categories" || modal.type === "edit-category") {
    const edit = modal.type === "edit-category";
    title = edit ? "Edit category" : "Add category";
    path = edit ? `/categories/${item.id}` : "/categories";
    method = edit ? "PATCH" : "POST";
    fields = [["name", "Category name", "text"]];
  }
  if (modal.type === "customers" || modal.type === "edit-customer") {
    const edit = modal.type === "edit-customer";
    title = edit ? "Edit customer" : "Add customer";
    path = edit ? `/customers/${item.id}` : "/customers";
    method = edit ? "PATCH" : "POST";
    fields = [
      ["name", "Customer name", "text"],
      ["email", "Email address", "email"],
      ["phone", "Phone number", "text"],
    ];
  }
  if (modal.type === "stock") {
    title = "Record stock movement";
    path = "/stock";
    fields = [
      ["productId", "Product", "select"],
      ["type", "Movement type", "movement"],
      ["quantity", "Quantity", "number"],
      ["note", "Note", "text"],
    ];
  }
  if (modal.type === "sales") {
    title = "Complete a sale";
    path = "/sales";
    fields = [
      ["productId", "Product", "select"],
      ["quantity", "Quantity", "number"],
      ["customerId", "Customer", "customer-select"],
      ["method", "Payment method", "method"],
      ["tax", "Tax amount", "number"],
    ];
  }
  if (modal.type === "team") {
    title = "Invite team member";
    path = "/users";
    fields = [
      ["name", "Full name", "text"],
      ["email", "Email address", "email"],
      ["password", "Temporary password", "password"],
      ["role", "Role", "role"],
    ];
  }
  function submit(e) {
    e.preventDefault();
    setError("");
    let body = { ...form };
    if (modal.type === "sales") {
      if (!body.productId || !body.quantity)
        return setError("Choose a product and quantity.");
      body.items = [
        { productId: body.productId, quantity: Number(body.quantity) },
      ];
      delete body.productId;
      delete body.quantity;
      body.tax = Number(body.tax || 0);
    }
    if (modal.type === "stock") {
      body.quantity = Number(body.quantity);
      if (!body.productId || !body.type)
        return setError("Choose a product and movement type.");
    }
    if (["products", "edit-product"].includes(modal.type)) {
      for (const k of ["price", "cost", "stock", "lowStockAt"])
        body[k] = Number(body[k] || 0);
      if (!body.categoryId) body.categoryId = null;
    }
    onSubmit(path, method, body);
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form className="modal" onSubmit={submit}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">WORKSPACE</span>
            <h2>{title}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-fields">
          {fields.map(([key, label, type]) => (
            <label key={key}>
              {label}
              {type === "select" ? (
                <select
                  value={form[key] || ""}
                  required
                  onChange={(e) => set(key, e.target.value)}
                >
                  <option value="">Select product</option>
                  {(data.products || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.stock} in stock
                    </option>
                  ))}
                </select>
              ) : type === "category-select" ? (
                <select
                  value={form[key] || ""}
                  onChange={(e) => set(key, e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {(data.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : type === "customer-select" ? (
                <select
                  value={form[key] || ""}
                  onChange={(e) => set(key, e.target.value)}
                >
                  <option value="">Walk-in customer</option>
                  {(data.customers || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : type === "movement" ? (
                <select
                  required
                  value={form[key] || "IN"}
                  onChange={(e) => set(key, e.target.value)}
                >
                  <option value="IN">Stock in</option>
                  <option value="OUT">Stock out</option>
                </select>
              ) : type === "method" ? (
                <select
                  value={form[key] || "CASH"}
                  onChange={(e) => set(key, e.target.value)}
                >
                  {["CASH", "CARD", "BANK_TRANSFER", "MOBILE"].map((m) => (
                    <option key={m} value={m}>
                      {cap(m)}
                    </option>
                  ))}
                </select>
              ) : type === "role" ? (
                <select
                  value={form[key] || "USER"}
                  onChange={(e) => set(key, e.target.value)}
                >
                  {["ADMIN", "USER", "VENDOR"].map((r) => (
                    <option key={r} value={r}>
                      {cap(r)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={type}
                  value={form[key] ?? ""}
                  min={type === "number" ? 0 : undefined}
                  step={
                    type === "number" && ["price", "cost", "tax"].includes(key)
                      ? "0.01"
                      : "1"
                  }
                  required={[
                    "name",
                    "sku",
                    "price",
                    "stock",
                    "productId",
                    "quantity",
                    "type",
                    "email",
                    "password",
                  ].includes(key)}
                  onChange={(e) => set(key, e.target.value)}
                  placeholder={label}
                />
              )}
            </label>
          ))}
        </div>
        {error && <div className="inline-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit">
            Save changes <ArrowUpRight size={15} />
          </button>
        </div>
      </form>
    </div>
  );
}

function pageDescription(page) {
  return (
    {
      Products: "Track pricing, availability, and product details.",
      Categories: "Keep products grouped in a way that makes sense.",
      Customers: "A simple record of the people who buy from you.",
      Stock: "Track every unit coming into or leaving your business.",
      Sales: "Review transactions and payment status.",
      Payments: "A clear record of money collected at checkout.",
      Reports: "A quick snapshot of the numbers behind your business.",
      "Team & access":
        "Manage who can access this workspace and what they can do.",
    }[page] || ""
  );
}
async function download(path, filename) {
  try {
    const payload = await api(path);
    const url = URL.createObjectURL(payload);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    window.alert(e.message);
  }
}

window.addEventListener("open-page", (event) =>
  window.dispatchEvent(
    new CustomEvent("stockroom:navigate", { detail: event.detail }),
  ),
);
