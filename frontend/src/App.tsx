import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine, ArrowLeftRight, Bell, BookOpen, CalendarDays, Check, ChevronDown, CircleDollarSign,
  ClipboardList, CreditCard, LayoutDashboard, LogOut, Menu, Plus, Search, Settings, Shield, Users,
  Armchair, X, AlertCircle, Clock3, UserRound, Wallet, Pencil, Send, KeyRound, TrendingUp, Trash2,
  ArrowRight, BadgeCheck, BookMarked, GraduationCap, Sparkles,
  Droplets, Lightbulb, Wifi, VolumeX,
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

type User = {
  id: string; name: string; email?: string; mobile?: string; role: "admin" | "student"; active: boolean;
  studentId?: string; fatherName?: string; address?: string; emergencyContact?: string; packageName?: string;
  whatsappNumber?: string; whatsappReminderOptIn?: boolean; whatsappReminderOptInAt?: string;
  whatsappAnnouncementOptIn?: boolean; whatsappAnnouncementOptInAt?: string;
  profilePhoto?: string; seatType?: "flexible" | "fixed";
  seatNumber?: string; monthlyFee?: number; membershipStart?: string; membershipEnd?: string; membershipActive?: boolean;
};
type Fee = {
  _id: string; student?: { _id?: string; name: string; studentId: string; mobile?: string; packageName?: string };
  period: string; amount: number; paidAmount: number; balance: number; dueDate: string; status: string;
};
type SettingsData = {
  libraryName: string; address: string; contact: string; seatCapacity: number; gracePeriodDays: number;
  packages: { name: string; price: number; seatType: string }[];
  remindersEnabled: boolean; whatsappRemindersEnabled: boolean; emailRemindersEnabled: boolean;
  oneTimeReminderDate?: string; oneTimeReminderTime?: string;
  whatsappTemplateName: string; whatsappTemplateLanguage: string; whatsappTemplateDraft: string;
  whatsappTemplateParameterFormat: "positional" | "named";
  whatsappAnnouncementTemplateName: string; whatsappAnnouncementTemplateLanguage: string;
  whatsappAnnouncementParameterFormat: "positional" | "named";
  emailReminderSubject: string; emailReminderBody: string;
};
type ReminderIntegrations = {
  whatsappConfigured: boolean; emailConfigured: boolean;
  announcementEmailConfigured: boolean; announcementWhatsAppConfigured: boolean;
};
type IntegrationCheck = { configured: boolean; ok: boolean; message: string };
type IntegrationChecks = { whatsapp: IntegrationCheck; email: IntegrationCheck };
type ImmediateReminderResult = {
  feesWithBalance: number; whatsappSent: number; emailSent: number; dashboardNotices: number;
  skipped: number; skippedNoConsent: number; skippedNoWhatsAppNumber: number; skippedNoEmailAddress: number;
  failed: number; whatsappConfigured: boolean; emailConfigured: boolean; whatsappEnabled: boolean; emailEnabled: boolean;
};
type ReminderRecord = {
  _id: string; student?: { name: string; studentId?: string }; recipientEmail?: string; fee?: { period: string; amount: number; dueDate: string };
  channel: "whatsapp" | "email"; status: "pending" | "sent" | "failed"; attemptedAt: string; sentAt?: string;
  error?: string; metaErrorCode?: number | null; metaHttpStatus?: number | null; metaErrorMessage?: string; providerMessageId?: string;
};
type AnnouncementChannelSummary = {
  configured: boolean; sent: number; failed: number; skipped: number; errors: string[];
  skippedNoConsent?: number; skippedNoNumber?: number;
};
type AnnouncementDeliverySummary = { email: AnnouncementChannelSummary; whatsapp: AnnouncementChannelSummary };
type Notice = { _id: string; title: string; message: string; createdAt: string; deliverySummary?: AnnouncementDeliverySummary };
type Payment = { _id: string; amount: number; method: string; transactionId?: string; receiptNumber: string; paidAt: string; fee?: { period: string }; student?: { name: string; studentId: string } };

const money = (value = 0) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
const date = (value?: string) => value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
const localDateInput = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const tokenKey = "balaji-library-token";
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
const packageSeatType = (pkg?: SettingsData["packages"][number]): "flexible" | "fixed" =>
  pkg && (pkg.seatType.toLowerCase().includes("flexible") || pkg.seatType.toLowerCase().includes("shared")) ? "flexible" : "fixed";

async function optimizePhoto(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG, or WebP photo under 10 MB.");
  }
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not process this photo.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const result = canvas.toDataURL("image/jpeg", 0.78);
  if (result.length > 600000) throw new Error("This photo could not be compressed enough. Choose a smaller image.");
  return result;
}

function StudentAvatar({ student, large = false }: { student: Pick<User, "name" | "profilePhoto">; large?: boolean }) {
  return student.profilePhoto
    ? <img className={`student-photo ${large ? "student-photo-large" : ""}`} src={student.profilePhoto} alt={`${student.name} profile`} />
    : <div className={`avatar ${large ? "profile-avatar" : "avatar-small"}`}>{student.name?.[0]?.toUpperCase() || "S"}</div>;
}

async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  if (!apiBaseUrl && !import.meta.env.DEV) {
    throw new Error("The library API is not configured. Set VITE_API_BASE_URL in Vercel and redeploy.");
  }
  const token = localStorage.getItem(tokenKey);
  const response = await fetch(`${apiBaseUrl}/api${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error("The library API did not return JSON. Check VITE_API_BASE_URL and backend deployment.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAuth, setShowAuth] = useState(false);
  const [loginRole, setLoginRole] = useState<"admin" | "student">("student");
  const [page, setPage] = useState("Overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState<ReactNode>(null);
  const [refresh, setRefresh] = useState(0);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem(tokenKey);
    if (!token) { setLoading(false); return; }
    api<{ user: User }>("/auth/me").then((data) => setUser(data.user)).catch(() => localStorage.removeItem(tokenKey)).finally(() => setLoading(false));
  }, []);

  const onLogin = (nextUser: User, token?: string) => {
    if (token) localStorage.setItem(tokenKey, token);
    setUser(nextUser);
    setShowAuth(false);
    setPage("Overview");
  };
  const logout = () => { localStorage.removeItem(tokenKey); setUser(null); setModal(null); };
  const changed = () => setRefresh((n) => n + 1);
  if (loading) return <div className="loading-screen"><div className="brand-mark"><BookOpen size={22} /></div><span>Balaji Library</span></div>;
  if (!user) {
    const openLogin = (role: "admin" | "student") => {
      setLoginRole(role);
      setShowAuth(true);
    };
    if (!showAuth) return <PublicLanding onLogin={openLogin} />;
    return <Login role={loginRole} onLogin={onLogin} onBack={() => setShowAuth(false)} />;
  }

  const studentLinks = [["Overview", LayoutDashboard], ["My profile", UserRound], ["Fee history", CreditCard], ["Announcements", Bell]];
  const adminLinks = [["Overview", LayoutDashboard], ["Students", Users], ["Seats", Armchair], ["Fees & payments", Wallet], ["Reports", ClipboardList], ["Reminder deliveries", Send], ["Announcements", Bell], ["Administrators", Shield], ["Settings", Settings]];
  const links = user.role === "admin" ? adminLinks : studentLinks;
  const pageTitle = page === "Overview" ? (user.role === "admin" ? "Overview" : "My dashboard") : page;

  return <div className="app-shell">
    <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><BookOpen size={21} /></div><div><strong>Balaji Library</strong><small>LIBRARY MANAGEMENT</small></div><button className="mobile-close" onClick={() => setSidebarOpen(false)}><X size={19} /></button></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav>{links.map(([label, Icon]: any) => <button key={label} className={`nav-link ${page === label ? "selected" : ""}`} onClick={() => { setPage(label); setSidebarOpen(false); }}><Icon size={18} /><span>{label}</span>{label === "Announcements" && <span className="nav-dot" />}</button>)}</nav>
      <div className="sidebar-bottom"><div className="support-card"><div className="support-icon"><BookOpen size={17} /></div><strong>Your library, in sync.</strong><p>Keep memberships and collections organized.</p></div>
        <button className="user-switch" onClick={logout}><div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div><div className="user-meta"><strong>{user.name}</strong><small>{user.role === "admin" ? "Administrator" : user.studentId}</small></div><LogOut size={16} /></button></div>
    </aside>
    {sidebarOpen && <button aria-label="Close menu" className="mobile-scrim" onClick={() => setSidebarOpen(false)} />}
    <main className="main-area">
      <header className="topbar"><button className="mobile-menu" onClick={() => setSidebarOpen(true)}><Menu size={21} /></button><div className="breadcrumbs">Library <span>/</span> <b>{pageTitle}</b></div><div className="top-actions"><span className="today-label"><CalendarDays size={16} /> {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><button className="icon-btn" title="Announcements" onClick={() => setPage("Announcements")}><Bell size={18} /></button><button className="top-profile" onClick={() => setPage(user.role === "student" ? "My profile" : "Settings")}><div className="avatar avatar-small">{user.name.slice(0, 1).toUpperCase()}</div><ChevronDown size={14} /></button></div></header>
      <div className="content">
        {page === "Overview" && <Overview user={user} refresh={refresh} go={setPage} notify={notify} />}
        {page === "Students" && user.role === "admin" && <StudentsPage refresh={refresh} notify={notify} openModal={setModal} changed={changed} />}
        {page === "Seats" && user.role === "admin" && <SeatsPage refresh={refresh} notify={notify} />}
        {page === "Fees & payments" && user.role === "admin" && <FeesPage refresh={refresh} notify={notify} openModal={setModal} />}
        {page === "Reports" && user.role === "admin" && <ReportsPage refresh={refresh} notify={notify} />}
        {page === "Reminder deliveries" && user.role === "admin" && <ReminderDeliveryReportPage notify={notify} />}
        {page === "Announcements" && <AnnouncementsPage user={user} refresh={refresh} notify={notify} />}
        {page === "Administrators" && user.role === "admin" && <AdminsPage refresh={refresh} notify={notify} />}
        {page === "Settings" && user.role === "admin" && <SettingsPage refresh={refresh} notify={notify} />}
        {page === "My profile" && user.role === "student" && <ProfilePage user={user} />}
        {page === "Fee history" && user.role === "student" && <StudentFees refresh={refresh} />}
      </div>
      <footer className="footer">© {new Date().getFullYear()} Balaji Library <span>Thoughtfully managed.</span></footer>
    </main>
    {modal && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal-card">{modal}</div></div>}
    {toast && <div className="toast"><Check size={17} />{toast}</div>}
  </div>;
}

function PublicLanding({ onLogin }: { onLogin: (role: "admin" | "student") => void }) {
  const [libraryName, setLibraryName] = useState("Balaji Library");
  const [apiNotice, setApiNotice] = useState("");
  const [packages, setPackages] = useState([
    { name: "Balaji Library", price: 450, seatType: "Shared / Flexible" },
    { name: "Fixed Seat", price: 500, seatType: "Permanently assigned" },
  ]);
  useEffect(() => {
    api<{ libraryName: string; packages: typeof packages }>("/public")
      .then((data) => {
        if (typeof data.libraryName === "string" && data.libraryName.trim()) setLibraryName(data.libraryName);
        if (Array.isArray(data.packages)) {
          const validPackages = data.packages.filter((pkg) =>
            pkg
            && typeof pkg.name === "string"
            && typeof pkg.price === "number"
            && typeof pkg.seatType === "string");
          if (validPackages.length) setPackages(validPackages);
        }
      })
      .catch(() => setApiNotice("Library service is unavailable. Live membership details and sign-in require the deployed backend API."));
  }, []);
  return <div className="landing-page">
    <header className="landing-nav">
      <a className="landing-brand" href="#home"><div className="brand-mark"><BookOpen size={21} /></div><span><strong>{libraryName}</strong><small>YOUR SPACE TO GROW</small></span></a>
      <nav className="landing-links"><a href="#about">Why Balaji</a><a href="#membership">Membership</a><a href="#features">Features</a></nav>
      <div className="landing-login-group"><button className="btn btn-secondary landing-admin-login" onClick={() => onLogin("admin")}>Admin login</button><button className="btn btn-primary landing-login" onClick={() => onLogin("student")}>Student login <ArrowRight size={16} /></button></div>
    </header>
    {apiNotice && <div className="landing-api-notice" role="status">{apiNotice} Set <code>VITE_API_BASE_URL</code> in Vercel to your backend HTTPS origin, then redeploy.</div>}
    <main>
      <section className="landing-hero" id="home">
        <div className="hero-copy">
          <div className="hero-kicker"><Sparkles size={14} /> A QUIETER PLACE TO DO GREAT THINGS</div>
          <h1>Make room for<br /><em>what matters.</em></h1>
          <p className="hero-description">A welcoming study space, a seat that’s yours, and a little more room to reach your goals. Find your focus at {libraryName}.</p>
          <div className="hero-actions"><button className="btn btn-primary hero-cta" onClick={() => onLogin("student")}>Student login <ArrowRight size={16} /></button><button className="btn btn-secondary" onClick={() => onLogin("admin")}>Admin login</button><a className="hero-secondary" href="#membership">Explore memberships <span>↓</span></a></div>
          <div className="hero-trust"><div className="trust-avatars"><span>B</span><span>L</span><span>✦</span></div><div><strong>Built around your study routine</strong><small>A calm, comfortable place to keep moving forward.</small></div></div>
        </div>
        <div className="hero-art" aria-label="Illustration of the Balaji Library reading room">
          <div className="art-glow" /><div className="floating-note"><span className="note-icon"><BookMarked size={16} /></span><span><b>Your next chapter</b><small>Starts with showing up.</small></span><BadgeCheck size={17} /></div>
          <div className="reading-room">
            <div className="room-sun" /><div className="room-window"><span /><span /><span /><span /></div>
            <div className="room-shelf"><i /><i /><i /><i /><i /><i /><i /></div>
            <div className="room-plant"><b /><i /><i /><i /></div>
            <div className="study-desk"><div className="desk-book"><i /><i /><i /></div><div className="desk-lamp"><i /><b /></div><span /></div>
            <div className="study-chair"><i /><b /></div><div className="room-floor" />
            <div className="room-caption"><div className="caption-dot" /><span><b>A little more focus.</b><small>A lot more possibility.</small></span><ArrowRight size={17} /></div>
          </div>
          <div className="art-stamp"><GraduationCap size={16} /><span>YOUR STUDY<br />SPACE</span></div>
        </div>
      </section>
      <section className="landing-benefits" id="about">
        <div><span className="benefit-icon"><VolumeX size={17} /></span><span><b>Quiet study space</b><small>A calm place to concentrate.</small></span></div>
        <div><span className="benefit-icon orange-benefit"><Droplets size={17} /></span><span><b>Drinking water</b><small>Water available at the library.</small></span></div>
        <div><span className="benefit-icon green-benefit"><Lightbulb size={17} /></span><span><b>Bright lighting</b><small>Comfortable light for reading.</small></span></div>
        <div><span className="benefit-icon wifi-benefit"><Wifi size={17} /></span><span><b>Wi-Fi access</b><small>Stay connected while you study.</small></span></div>
      </section>
      <section className="membership-section" id="membership">
        <div className="landing-section-heading"><div><div className="eyebrow">SIMPLE MEMBERSHIPS</div><h2>A good place to begin.</h2><p>Choose the seat style that works for you. We’ll take care of the details.</p></div><button className="text-button" onClick={() => onLogin("student")}>Already a member? Sign in →</button></div>
        <div className="package-cards">{packages.map((pkg, index) => <article className={`package-card ${index === 1 ? "featured-package" : ""}`} key={pkg.name}>
          <div className="package-card-top"><span className={`package-icon p${index}`}><Armchair size={19} /></span>{index === 1 && <span className="popular-tag">A LITTLE EXTRA YOURS</span>}</div>
          <h3>{pkg.name}</h3><p className="package-type">{pkg.seatType}</p>
          <div className="package-price"><strong>{money(pkg.price)}</strong><span> / month</span></div>
          <div className="package-includes"><span><Check size={14} /> Comfortable study space</span><span><Check size={14} /> Member dashboard & fee history</span><span><Check size={14} /> Friendly library support</span></div>
          <button className={index === 1 ? "btn btn-primary package-button" : "btn btn-secondary package-button"} onClick={() => onLogin("student")}>Student login <ArrowRight size={15} /></button>
        </article>)}</div>
      </section>
      <section className="landing-feature-band" id="features">      <div><div className="eyebrow">MORE TIME FOR WHAT YOU CAME TO DO</div><h2>Your library life,<br />a little more organized.</h2><p>Clear membership details, easy-to-check fee history, and helpful library updates—together in one simple member space.</p><button className="btn btn-light" onClick={() => onLogin("student")}>Student login <ArrowRight size={16} /></button></div><div className="feature-mini-grid"><div><BookOpen size={18} /><b>Your membership</b><span>Seat and plan details, all in one place.</span></div><div><CreditCard size={18} /><b>Fee history</b><span>See dues and confirmed payments clearly.</span></div><div><Bell size={18} /><b>Library updates</b><span>Stay in the know with member notices.</span></div><div><Shield size={18} /><b>Private by design</b><span>Your account, your personal details.</span></div></div></section>
      <section className="landing-bottom-cta"><div><span className="benefit-icon"><BookOpen size={17} /></span><div><b>Already part of the library?</b><small>Your member space is one click away.</small></div></div><div className="landing-login-group"><button className="btn btn-secondary landing-admin-login" onClick={() => onLogin("admin")}>Admin login</button><button className="btn btn-primary" onClick={() => onLogin("student")}>Student login <ArrowRight size={16} /></button></div></section>
    </main>
    <footer className="landing-footer"><a className="landing-brand" href="#home"><div className="brand-mark"><BookOpen size={18} /></div><span><strong>{libraryName}</strong><small>YOUR SPACE TO GROW</small></span></a><span>© {new Date().getFullYear()} {libraryName}. A quieter place to focus.</span><div className="landing-login-group"><button className="text-button" onClick={() => onLogin("admin")}>Admin login</button><button className="text-button" onClick={() => onLogin("student")}>Student login</button></div></footer>
  </div>;
}

function Login({ role, onLogin, onBack }: { role: "admin" | "student"; onLogin: (user: User, token?: string) => void; onBack: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try { const result = await api<{ user: User; token: string }>("/auth/login", { method: "POST", body: JSON.stringify({ ...form, role }) }); onLogin(result.user, result.token); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="auth-page"><button className="auth-back" onClick={onBack}>← Back to Balaji Library</button><div className="auth-brand"><div className="brand-mark"><BookOpen size={24} /></div><strong>Balaji Library</strong><span>ONE SPACE. BETTER LEARNING.</span></div><div className="auth-card"><div className="eyebrow">{role === "admin" ? "ADMINISTRATOR ACCESS" : "STUDENT ACCESS"}</div><h1>{role === "admin" ? "Admin login." : "Welcome back."}</h1><p className="muted">Sign in to your {role === "admin" ? "library management workspace" : "student dashboard"}.</p><form onSubmit={submit} className="form-stack"><label>Email address<input name="email" type="email" required autoComplete="username" placeholder="you@example.com" /></label><label>Password<input name="password" type="password" required autoComplete="current-password" placeholder="Enter your password" /></label>{error && <div className="form-error"><AlertCircle size={16} />{error}</div>}<button className="btn btn-primary btn-wide" disabled={busy}>{busy ? "Signing in…" : `Sign in as ${role === "admin" ? "admin" : "student"}`} <span>→</span></button></form><div className="auth-note"><Shield size={15} />Secure access for library members</div><button className="role-switch" onClick={() => onBack()}>{role === "admin" ? "Not an admin? Return to the home page." : "Are you an admin? Return to the home page."}</button></div><div className="auth-foot">© 2026 Balaji Library · A quieter place to focus.</div></div>;
}

function SectionHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="section-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</div>;
}
function Metric({ label, value, note, icon: Icon, tone = "blue" }: any) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><div className={`metric-icon ${tone}`}><Icon size={18} /></div></div><strong className="metric-value">{value}</strong>{note && <small>{note}</small>}</div>;
}
function Status({ value }: { value: string }) {
  const color = ["paid", "active", "occupied", "sent"].includes(value.toLowerCase()) ? "green" : ["overdue", "inactive", "failed"].includes(value.toLowerCase()) ? "red" : ["reserved", "partial", "pending", "processing"].includes(value.toLowerCase()) ? "amber" : "blue";
  return <span className={`status ${color}`}><i />{value}</span>;
}
function Empty({ title, text }: { title: string; text?: string }) { return <div className="empty-state"><div><BookOpen size={22} /></div><strong>{title}</strong><span>{text}</span></div>; }

function Overview({ user, refresh, go, notify }: { user: User; refresh: number; go: (p: string) => void; notify: (s: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/dashboard").then(setData).catch((e) => setError(e.message)); }, [refresh]);
  if (error) return <div className="form-error"><AlertCircle size={17} />{error}</div>;
  if (!data) return <div className="page-skeleton" />;
  if (user.role === "student") {
    const outstanding = data.fees?.reduce((sum: number, f: Fee) => sum + f.balance, 0) || 0;
    const latestFee = data.fees?.[0];
    return <><SectionHeading eyebrow="YOUR LIBRARY AT A GLANCE" title={`Welcome, ${user.name.split(" ")[0]}.`} description="Here’s your membership and fee snapshot." action={<span className="member-id"><span>MEMBER ID</span><strong>{user.studentId}</strong></span>} />
      <div className="metric-grid student-metrics"><Metric label="Membership" value={user.packageName || "—"} note={user.membershipActive ? "Your plan is active" : "Please contact the library"} icon={BookOpen} /><Metric label="Your seat" value={user.seatNumber || "Flexible"} note={`${user.seatType || "flexible"} seat`} icon={Armchair} tone="orange" /><Metric label="Monthly fee" value={money(user.monthlyFee)} note="Membership fee" icon={CircleDollarSign} tone="purple" /><Metric label="Amount due" value={money(outstanding)} note={latestFee ? `Next due ${date(latestFee.dueDate)}` : "No fee records yet"} icon={Clock3} tone={outstanding ? "red" : "green"} /></div>
      <div className="student-lower"><div className="panel"><div className="panel-heading"><div><h2>Recent fee activity</h2><p>Your latest membership fee records</p></div><button className="text-button" onClick={() => go("Fee history")}>View history →</button></div>{data.fees?.length ? <div className="table-wrap"><table><thead><tr><th>Billing period</th><th>Due date</th><th>Amount</th><th>Status</th></tr></thead><tbody>{data.fees.slice(0, 5).map((fee: Fee) => <tr key={fee._id}><td><strong>{fee.period}</strong></td><td>{date(fee.dueDate)}</td><td>{money(fee.amount)}</td><td><Status value={fee.status} /></td></tr>)}</tbody></table></div> : <Empty title="No fee records yet" text="Your membership fees will appear here." />}</div><div className="panel notice-panel"><div className="panel-heading"><div><h2>Library announcements</h2><p>News from your library</p></div></div>{data.notices?.length ? data.notices.slice(0, 3).map((n: Notice) => <div className="notice-item" key={n._id}><span className="notice-bullet" /><div><strong>{n.title}</strong><p>{n.message}</p><small>{date(n.createdAt)}</small></div></div>) : <Empty title="All caught up" text="New announcements will appear here." />}</div></div>
      <div className="profile-nudge"><div className="nudge-icon"><UserRound size={20} /></div><div><strong>Your account information</strong><p>Profile details are view-only. Contact library staff if anything needs to be corrected.</p></div><button className="btn btn-secondary" onClick={() => go("My profile")}>View profile</button></div>
    </>;
  }
  const s = data.stats;
  const metrics = [
    ["Total students", s.totalStudents, `${s.activeStudents} active members`, Users, "blue"], ["Active students", s.activeStudents, "Currently enrolled", UserRound, "green"],
    ["Inactive students", s.inactiveStudents, "Not currently active", Users, "orange"], ["Available seats", `${s.availableSeats} / ${s.totalSeats}`, `${s.occupiedSeats} seats occupied`, Armchair, "purple"],
    ["Today's collection", money(s.todayCollection), "Payments received today", Wallet, "green"], ["Monthly revenue", money(s.monthlyRevenue), "Collected this month", TrendingUp, "blue"],
    ["Pending fees", money(s.pendingFees), "Across all fee records", CircleDollarSign, "orange"], ["Overdue payments", s.overduePayments, "Past grace period", Clock3, "red"],
  ] as const;
  return <><SectionHeading eyebrow="LIBRARY OVERVIEW" title="Good morning, " description="Here’s what’s happening at your library today." action={<button className="btn btn-primary" onClick={() => go("Students")}><Plus size={17} /> Add student</button>} /><div className="metric-grid">{metrics.map(([label, value, note, Icon, tone]) => <Metric key={label} label={label} value={value} note={note} icon={Icon} tone={tone} />)}</div>
    <div className="dashboard-grid"><div className="panel chart-panel"><div className="panel-heading"><div><h2>Collection overview</h2><p>Fee payments · last 6 months</p></div><span className="chart-legend"><i /> Collections</span></div><div className="chart-wrap">{data.revenueByMonth?.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.revenueByMonth.map((m: any) => ({ month: new Date(`${m._id}-01`).toLocaleDateString("en", { month: "short" }), amount: m.amount }))}><defs><linearGradient id="revenue" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3968db" stopOpacity={0.19} /><stop offset="95%" stopColor="#3968db" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#edf0f5" vertical={false} /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 12 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 12 }} tickFormatter={(v) => `₹${v / 1000}k`} /><Tooltip formatter={(v: any) => money(v)} /><Area type="monotone" dataKey="amount" stroke="#3968db" strokeWidth={2.5} fill="url(#revenue)" /></AreaChart></ResponsiveContainer> : <Empty title="No collections to chart" text="Recorded payments will appear here." />}</div></div><div className="panel distribution-panel"><div className="panel-heading"><div><h2>Membership mix</h2><p>Students by package</p></div></div>{data.packageDistribution?.map((pkg: any, i: number) => <div className="distribution-row" key={pkg.name}><div className={`distribution-mark d${i}`}>{pkg.name.slice(0, 1)}</div><div className="distribution-meta"><strong>{pkg.name}</strong><div className="progress-track"><span style={{ width: `${s.totalStudents ? pkg.count / s.totalStudents * 100 : 0}%` }} /></div></div><b>{pkg.count}</b></div>)}<button className="panel-link" onClick={() => go("Students")}>Manage students <span>→</span></button></div></div>
    <div className="panel recent-panel"><div className="panel-heading"><div><h2>Recently registered</h2><p>Student and library details for your latest members</p></div><button className="text-button" onClick={() => go("Students")}>All students →</button></div>{data.recentStudents?.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Student ID</th><th>Father’s name</th><th>Mobile</th><th>WhatsApp</th><th>Full address</th><th>Seat number</th><th>Seat type</th><th>Package</th><th>Joining date</th></tr></thead><tbody>{data.recentStudents.map((s2: User) => <tr key={s2.id}><td><div className="person-cell"><StudentAvatar student={s2} /><strong>{s2.name}</strong></div></td><td className="mono">{s2.studentId}</td><td>{s2.fatherName || "—"}</td><td>{s2.mobile || "—"}</td><td>{s2.whatsappNumber || "—"}</td><td className="address-cell">{s2.address || "—"}</td><td>{s2.seatNumber || "—"}</td><td><Status value={s2.seatType || "flexible"} /></td><td>{s2.packageName}<small className="table-sub">{money(s2.monthlyFee)} / month</small></td><td>{date(s2.membershipStart)}</td></tr>)}</tbody></table></div> : <Empty title="No students yet" text="Add a student to start building your library." />}</div>
  </>;
}

function StudentsPage({ refresh, notify, openModal, changed }: any) {
  const [students, setStudents] = useState<User[]>([]);
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const load = useCallback(() => Promise.all([api<{ students: User[] }>("/students"), api<{ settings: SettingsData }>("/settings")]).then(([a, b]) => { setStudents(a.students); setSettings(b.settings); }).catch((e) => notify(e.message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const filtered = useMemo(() => students.filter((s) => (!status || (status === "active" ? s.membershipActive : !s.membershipActive)) && `${s.name} ${s.studentId} ${s.mobile} ${s.whatsappNumber} ${s.fatherName}`.toLowerCase().includes(query.toLowerCase())), [students, query, status]);
  const addStudent = () => openModal(<StudentForm packages={settings?.packages || []} onClose={() => openModal(null)} onSave={async (payload: any) => { await api("/students", { method: "POST", body: JSON.stringify(payload) }); openModal(null); notify("Student registered and first fee record created."); changed(); load(); }} />);
  const toggle = async (s: User) => { try { await api(`/students/${s.id}`, { method: "PATCH", body: JSON.stringify({ membershipActive: !s.membershipActive }) }); notify(s.membershipActive ? "Membership deactivated." : "Membership reactivated."); load(); } catch (e) { notify((e as Error).message); } };
  const removeStudent = async (student: User) => {
    if (!window.confirm(`Permanently delete ${student.name} (${student.studentId}) and all linked fees, payments, receipts, reminder attempts, and private notices? This cannot be undone.`)) return;
    try { await api(`/students/${student.id}`, { method: "DELETE" }); notify("Student and all linked records permanently deleted."); changed(); load(); }
    catch (e) { notify((e as Error).message); }
  };
  const edit = (student: User) => openModal(<StudentEditForm student={student} packages={settings?.packages || []} onClose={() => openModal(null)} onSave={async (payload: any) => {
    const { password, ...details } = payload;
    await api(`/students/${student.id}`, { method: "PATCH", body: JSON.stringify(details) });
    if (password) await api(`/students/${student.id}/password`, { method: "PATCH", body: JSON.stringify({ password }) });
    openModal(null); notify("Student details updated."); changed(); load();
  }} />);
  const exportColumns: { label: string; value: (student: User) => string }[] = [
    { label: "Student ID", value: (s) => s.studentId || "" },
    { label: "Full name", value: (s) => s.name },
    { label: "Email", value: (s) => s.email || "" },
    { label: "Mobile", value: (s) => s.mobile || "" },
    { label: "WhatsApp", value: (s) => s.whatsappNumber || "" },
    { label: "Father's name", value: (s) => s.fatherName || "" },
    { label: "Emergency contact", value: (s) => s.emergencyContact || "" },
    { label: "Address", value: (s) => s.address || "" },
    { label: "Membership package", value: (s) => s.packageName || "" },
    { label: "Monthly fee (INR)", value: (s) => String(s.monthlyFee ?? "") },
    { label: "Seat type", value: (s) => s.seatType || "" },
    { label: "Seat number", value: (s) => s.seatNumber || "" },
    { label: "Membership start", value: (s) => s.membershipStart ? date(s.membershipStart) : "" },
    { label: "Membership end", value: (s) => s.membershipEnd ? date(s.membershipEnd) : "" },
    { label: "Membership status", value: (s) => s.membershipActive ? "Active" : "Inactive" },
    { label: "Account status", value: (s) => s.active ? "Active" : "Inactive" },
  ];
  const exportCsv = () => {
    const escapeCsv = (value: string) => {
      const safe = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [
      exportColumns.map((column) => escapeCsv(column.label)).join(","),
      ...filtered.map((student) => exportColumns.map((column) => escapeCsv(column.value(student))).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `balaji-library-students-${localDateInput()}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPdf = () => {
    const popup = window.open("", "_blank");
    if (!popup) { notify("Allow pop-ups to print or save the student list as PDF."); return; }
    popup.opener = null;
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
    const records = filtered.map((student) => `<article class="student"><h2>${escapeHtml(student.name)} <span>${escapeHtml(student.studentId || "")}</span></h2><dl>${exportColumns.slice(2).map((column) => `<div><dt>${escapeHtml(column.label)}</dt><dd>${escapeHtml(column.value(student) || "—")}</dd></div>`).join("")}</dl></article>`).join("");
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Balaji Library — Student details</title><style>
      *{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#24334a;margin:24px}header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #315fc9;padding-bottom:12px;margin-bottom:16px}h1{font-size:20px;margin:0 0 5px}header p{font-size:11px;color:#63738b;margin:0}.print{padding:9px 13px;border:0;border-radius:5px;background:#315fc9;color:white;font-size:12px;cursor:pointer}.student{break-inside:avoid;border:1px solid #dfe5ee;border-radius:7px;padding:12px;margin:0 0 12px}.student h2{font-size:14px;margin:0 0 9px}.student h2 span{font-size:11px;color:#64748b;font-weight:400;margin-left:6px}dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 14px;margin:0}dl div{min-width:0}dt{font-size:9px;color:#78869a;margin-bottom:3px}dd{font-size:11px;margin:0;overflow-wrap:anywhere;white-space:pre-wrap}@page{size:landscape;margin:12mm}@media print{body{margin:0}.print{display:none}}
    </style></head><body><header><div><h1>Balaji Library — Student details</h1><p>${filtered.length} student${filtered.length === 1 ? "" : "s"} · Generated ${escapeHtml(new Date().toLocaleString("en-IN"))}${query.trim() || status ? ` · Filter: ${escapeHtml([query.trim(), status].filter(Boolean).join(" / "))}` : ""}</p></div><button class="print" onclick="window.print()">Print / Save as PDF</button></header>${records}</body></html>`);
    popup.document.close();
  };
  return <><SectionHeading eyebrow="MEMBER DIRECTORY" title="Students" description="Manage student records, membership, seat assignments, and permanent deletion." action={<div className="student-export-actions"><button className="btn btn-secondary" disabled={!filtered.length} onClick={exportCsv}><ArrowDownToLine size={16} /> Export CSV</button><button className="btn btn-secondary" disabled={!filtered.length} onClick={exportPdf}><ClipboardList size={16} /> Export PDF</button><button className="btn btn-primary" onClick={addStudent}><Plus size={17} /> Register student</button></div>} /><div className="panel directory-panel"><div className="directory-toolbar"><div className="search-field"><Search size={17} /><input placeholder="Search name, mobile, WhatsApp, or ID" value={query} onChange={(e) => setQuery(e.target.value)} /></div><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><span className="result-count">{filtered.length} students</span></div>{filtered.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Student ID</th><th>Father’s name</th><th>Mobile</th><th>WhatsApp</th><th>Full address</th><th>Seat number</th><th>Seat type</th><th>Membership package</th><th>Joining date</th><th>Status</th><th /></tr></thead><tbody>{filtered.map((s) => <tr key={s.id}><td><div className="person-cell"><StudentAvatar student={s} /><strong>{s.name}</strong></div></td><td className="mono">{s.studentId}</td><td>{s.fatherName || "—"}</td><td>{s.mobile || "—"}</td><td>{s.whatsappNumber || "—"}</td><td className="address-cell">{s.address || "—"}</td><td>{s.seatNumber || "—"}</td><td><Status value={s.seatType || "flexible"} /></td><td>{s.packageName}<small className="table-sub">{money(s.monthlyFee)} / month</small></td><td>{date(s.membershipStart)}</td><td><Status value={s.membershipActive ? "Active" : "Inactive"} /></td><td><div className="row-actions"><button className="table-action" title="Edit student" onClick={() => edit(s)}><Pencil size={15} /></button><button className="table-action" title="Toggle membership" onClick={() => toggle(s)}><ArrowLeftRight size={16} /></button><button className="table-action delete-action" title="Permanently delete student and linked records" aria-label={`Permanently delete ${s.name}`} onClick={() => removeStudent(s)}><Trash2 size={15} /></button></div></td></tr>)}</tbody></table></div> : <Empty title="No matching students" text="Adjust your search or register a new student." />}</div></>;
}

function StudentForm({ packages, onClose, onSave }: any) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [seatType, setSeatType] = useState<"flexible" | "fixed">(packageSeatType(packages[0]));
  const withIndiaCountryCode = (value: string) => `+91${value.replace(/\D/g, "")}`;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    const raw: any = Object.fromEntries(new FormData(e.currentTarget));
    try { await onSave({ ...raw, mobile: withIndiaCountryCode(raw.mobile), whatsappNumber: withIndiaCountryCode(raw.whatsappNumber), whatsappReminderOptIn: raw.whatsappReminderOptIn === "true", whatsappAnnouncementOptIn: raw.whatsappAnnouncementOptIn === "true", seatNumber: raw.seatNumber || "", profilePhoto: photoFile ? await optimizePhoto(photoFile) : photo }); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <><div className="modal-heading"><div><div className="eyebrow">NEW MEMBER</div><h2>Register a student</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div><form className="form-stack modal-form" onSubmit={submit}><div className="form-grid"><PhotoPicker value={photo} onChange={(file) => { setPhotoFile(file); if (!file) setPhoto(""); }} /><label>Student name<input name="name" required /></label><label>Father’s name<input name="fatherName" required /></label><label>Mobile number<span className="phone-number-input"><span className="phone-country-code">+91</span><input name="mobile" type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[0-9]{10}" maxLength={10} placeholder="9876543210" title="Enter a 10-digit Indian number; +91 is added automatically." required /></span><small>Enter 10 digits; country code +91 is added.</small></label><label>WhatsApp number<span className="phone-number-input"><span className="phone-country-code">+91</span><input name="whatsappNumber" type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[0-9]{10}" maxLength={10} placeholder="9876543210" title="Enter a 10-digit Indian number; +91 is added automatically." required /></span><small>Enter 10 digits; country code +91 is added.</small></label><label>Email address<input name="email" type="email" required /></label><label className="reminder-option full-field"><input name="whatsappReminderOptIn" type="checkbox" value="true" /><span><strong>WhatsApp fee reminder consent confirmed</strong><small>Check only after the student has agreed to receive fee reminders.</small></span></label><label className="reminder-option full-field"><input name="whatsappAnnouncementOptIn" type="checkbox" value="true" /><span><strong>WhatsApp announcement consent confirmed</strong><small>Separate consent for library announcements; leave unchecked unless the student agreed.</small></span></label><label>Temporary password<input name="password" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete="new-password" placeholder="4-digit PIN" title="Enter exactly 4 digits." required /><small>Exactly 4 digits (less secure; easy to guess).</small></label><label className="full-field">Full address<input name="address" required /></label><MembershipFields packages={packages} onSeatTypeChange={setSeatType} /><label>Seat number<input name="seatNumber" required={seatType === "fixed"} placeholder="Required for a fixed seat, e.g. S04" /></label><label>Joining date<input name="membershipStart" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label></div>{error && <div className="form-error"><AlertCircle size={16} />{error}</div>}<div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Registering…" : "Register student"}</button></div><div className="form-hint">A unique Student ID and the first monthly fee record are created on registration. No payment is marked until recorded.</div></form></>;
}
function StudentEditForm({ student, packages, onClose, onSave }: any) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState(student.profilePhoto || "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [seatType, setSeatType] = useState<"flexible" | "fixed">(packageSeatType(packages.find((pkg: any) => pkg.name === student.packageName)));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    const raw: any = Object.fromEntries(new FormData(e.currentTarget));
    try { await onSave({ ...raw, profilePhoto: photoFile ? await optimizePhoto(photoFile) : photo, membershipActive: raw.membershipActive === "true", whatsappReminderOptIn: raw.whatsappReminderOptIn === "true", whatsappAnnouncementOptIn: raw.whatsappAnnouncementOptIn === "true" }); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="modal-heading"><div><div className="eyebrow">MEMBER DETAILS · {student.studentId}</div><h2>Edit student</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
    <form className="form-stack modal-form" onSubmit={submit}>
      <div className="form-grid">
        <PhotoPicker value={photo} onChange={(file) => { setPhotoFile(file); if (!file) setPhoto(""); }} />
        <label>Student name<input name="name" defaultValue={student.name} required /></label>
        <label>Father’s name<input name="fatherName" defaultValue={student.fatherName} required /></label>
        <label>Mobile number<input name="mobile" type="tel" defaultValue={student.mobile} required /></label>
        <label>WhatsApp number<input name="whatsappNumber" type="tel" defaultValue={student.whatsappNumber} required /></label>
        <label>Email address<input name="email" type="email" defaultValue={student.email} required /></label>
        <label className="reminder-option full-field"><input name="whatsappReminderOptIn" type="checkbox" value="true" defaultChecked={student.whatsappReminderOptIn === true} /><span><strong>WhatsApp fee reminder consent confirmed</strong><small>Enable only after valid student consent is on file.{student.whatsappReminderOptInAt ? ` Recorded ${date(student.whatsappReminderOptInAt)}.` : ""}</small></span></label>
        <label className="reminder-option full-field"><input name="whatsappAnnouncementOptIn" type="checkbox" value="true" defaultChecked={student.whatsappAnnouncementOptIn === true} /><span><strong>WhatsApp announcement consent confirmed</strong><small>Separate consent for library announcements.{student.whatsappAnnouncementOptInAt ? ` Recorded ${date(student.whatsappAnnouncementOptInAt)}.` : ""}</small></span></label>
        <MembershipFields packages={packages} initialPackage={student.packageName} onSeatTypeChange={setSeatType} />
        <label>Seat number<input name="seatNumber" defaultValue={student.seatNumber} required={seatType === "fixed"} placeholder="Required for a fixed seat" /></label>
        <label>Membership status<select name="membershipActive" defaultValue={String(student.membershipActive)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
        <label className="full-field">Full address<input name="address" defaultValue={student.address} required /></label>
        <label>Joining date<input name="membershipStart" type="date" defaultValue={student.membershipStart?.slice(0, 10)} required /></label>
        <label>Reset password <small>Leave blank to keep the current password · exactly 4 digits if changed (less secure).</small><input name="password" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete="new-password" placeholder="4-digit PIN" /></label>
      </div>
      {error && <div className="form-error"><AlertCircle size={16} />{error}</div>}
      <div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
    </form>
  </>;
}
function MembershipFields({ packages, initialPackage, onSeatTypeChange }: { packages: SettingsData["packages"]; initialPackage?: string; onSeatTypeChange: (seatType: "flexible" | "fixed") => void }) {
  const initial = packages.find((pkg) => pkg.name === initialPackage) || packages[0];
  const [seatType, setSeatType] = useState<"flexible" | "fixed">(packageSeatType(initial));
  const [packageName, setPackageName] = useState(initial?.name || "");
  const options = packages.filter((pkg) => packageSeatType(pkg) === seatType);
  const changeSeatType = (next: "flexible" | "fixed") => {
    setSeatType(next);
    onSeatTypeChange(next);
    setPackageName(packages.find((pkg) => packageSeatType(pkg) === next)?.name || "");
  };
  return <><label>Seat type<select name="seatType" value={seatType} onChange={(e) => changeSeatType(e.target.value as "flexible" | "fixed")}><option value="flexible">Flexible</option><option value="fixed">Fixed</option></select></label><label>Membership package<select name="packageName" value={packageName} required onChange={(e) => setPackageName(e.target.value)}>{options.map((pkg) => <option key={pkg.name} value={pkg.name}>{pkg.name} · {money(pkg.price)} / month</option>)}</select></label></>;
}
function PhotoPicker({ value, onChange }: { value: string; onChange: (file: File | null) => void }) {
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  return <div className="photo-field full-field"><span>Student photo <small>(optional · JPEG, PNG, or WebP)</small></span><div className="photo-picker"><img className={`student-photo student-photo-large ${!preview && !value ? "photo-hidden" : ""}`} src={preview || value} alt="Student photo preview" /><div className={`avatar profile-avatar ${preview || value ? "photo-hidden" : ""}`}>S</div><label className="btn btn-secondary photo-button">{value || preview ? "Change photo" : "Upload photo"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { setError(""); const file = e.target.files?.[0]; if (file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024)) { setError("Choose a JPEG, PNG, or WebP photo under 10 MB."); e.target.value = ""; return; } if (preview) URL.revokeObjectURL(preview); const next = file ? URL.createObjectURL(file) : ""; setPreview(next); onChange(file || null); }} /></label>{(value || preview) && <button type="button" className="text-button" onClick={() => { if (preview) URL.revokeObjectURL(preview); setPreview(""); onChange(null); }}>Remove</button>}</div>{error && <small className="photo-error">{error}</small>}</div>;
}

function SeatsPage({ refresh, notify }: any) {
  const [seats, setSeats] = useState<any[]>([]);
  const load = useCallback(() => api<{ seats: any[] }>("/seats").then((d) => setSeats(d.seats)).catch((e) => notify(e.message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const occupied = seats.filter((s) => s.status === "occupied").length;
  const setStatus = async (seat: any) => {
    if (seat.status === "occupied") { notify(`${seat.number} is assigned to ${seat.student?.name}.`); return; }
    const status = seat.status === "reserved" ? "available" : "reserved";
    try { await api(`/seats/${seat.number}`, { method: "PATCH", body: JSON.stringify({ status }) }); load(); notify(`${seat.number} marked ${status}.`); } catch (e) { notify((e as Error).message); }
  };
  const deleteReservation = async (seat: any) => {
    if (!window.confirm(`Remove the reservation for ${seat.number}?`)) return;
    try { await api(`/seats/${seat.number}`, { method: "DELETE" }); load(); notify(`${seat.number} reservation removed.`); }
    catch (e) { notify((e as Error).message); }
  };
  return <><SectionHeading eyebrow="SPACE MANAGEMENT" title="Seat plan" description="Live view of library seating and assignments." action={<div className="occupancy-pill"><span />{seats.length ? Math.round(occupied / seats.length * 100) : 0}% occupied</div>} /><div className="seat-summary"><div><span className="seat-key occupied-key" /> Occupied <b>{occupied}</b></div><div><span className="seat-key available-key" /> Available <b>{seats.length - occupied - seats.filter((s) => s.status === "reserved").length}</b></div><div><span className="seat-key reserved-key" /> Reserved <b>{seats.filter((s) => s.status === "reserved").length}</b></div><span className="seat-instruction">Select a free seat to reserve or release it.</span></div><div className="panel seating-panel"><div className="desk-area"><span>LIBRARY READING ROOM</span></div><div className="seat-grid">{seats.map((seat) => <div key={seat.number} className="seat-card"><button disabled={seat.status === "occupied"} onClick={() => setStatus(seat)} className={`seat ${seat.status}`} title={seat.student ? `${seat.student.name} · ${seat.student.studentId}` : `${seat.number} · Click to ${seat.status === "reserved" ? "release" : "reserve"}`}><Armchair size={21} /><b>{seat.number}</b>{seat.student && <small>{seat.student.name}</small>}</button>{seat.status === "reserved" && <button className="seat-delete delete-action" aria-label={`Delete ${seat.number} reservation`} title={`Delete ${seat.number} reservation`} onClick={() => deleteReservation(seat)}><Trash2 size={13} /></button>}</div>)}</div>{!seats.length && <Empty title="No seats configured" text="Update the total seat capacity in settings." />}</div></>;
}

function FeesPage({ refresh, notify, openModal }: any) {
  const [fees, setFees] = useState<Fee[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tab, setTab] = useState("Pending fees");
  const load = useCallback(() => Promise.all([api<{ fees: Fee[] }>("/fees"), api<{ payments: Payment[] }>("/payments")]).then(([f, p]) => { setFees(f.fees); setPayments(p.payments); }).catch((e) => notify(e.message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const pending = fees.filter((f) => f.balance > 0);
  const visibleFees = tab === "All fee records" ? fees : pending;
  const recordPayment = (fee: Fee) => {
    let close: () => void;
    const finish = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); const raw = Object.fromEntries(new FormData(e.currentTarget));
      try { await api(`/fees/${fee._id}/payments`, { method: "POST", body: JSON.stringify({ ...raw, amount: Number(raw.amount) }) }); close(); notify("Payment recorded. Receipt is ready in payment history."); load(); }
      catch (err) { notify((err as Error).message); }
    };
    close = () => openModal(null);
    openModal(<><div className="modal-heading"><div><div className="eyebrow">RECEIVE PAYMENT</div><h2>{fee.student?.name || "Student payment"}</h2><p>{fee.period} · Remaining {money(fee.balance)}</p></div><button className="icon-btn" onClick={close}><X size={18} /></button></div><form className="form-stack" onSubmit={finish}><label>Payment amount<input name="amount" type="number" min="1" max={fee.balance} step="0.01" defaultValue={fee.balance} required /></label><label>Payment method<select name="method"><option>Cash</option><option>UPI</option><option>Bank Transfer</option></select></label><label>Transaction ID <span className="muted">(optional)</span><input name="transactionId" /></label><div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={close}>Cancel</button><button className="btn btn-primary"><CreditCard size={16} /> Record payment</button></div></form></>);
  };
  const removeFee = async (fee: Fee) => {
    if (!window.confirm(`Permanently delete the ${fee.period} fee for ${fee.student?.name || "this student"}, along with its payments, receipts, and reminder attempts? This cannot be undone.`)) return;
    try { await api(`/fees/${fee._id}`, { method: "DELETE" }); notify("Fee and linked records deleted."); load(); }
    catch (err) { notify((err as Error).message); }
  };
  const removePayment = async (payment: Payment) => {
    if (!window.confirm(`Permanently delete receipt ${payment.receiptNumber} for ${money(payment.amount)}? The fee balance will be recalculated. This cannot be undone.`)) return;
    try { await api(`/payments/${payment._id}`, { method: "DELETE" }); notify("Payment and receipt deleted; fee balance recalculated."); load(); }
    catch (err) { notify((err as Error).message); }
  };
  return <>
    <SectionHeading eyebrow="FINANCE" title="Fees & payments" description="Record verified payments and manage fee and payment records." action={<button className="btn btn-secondary" onClick={async () => { try { const r = await api<{ created: number }>("/fees/generate", { method: "POST" }); notify(`${r.created} new monthly fee records created.`); load(); } catch (e) { notify((e as Error).message); } }}><CalendarDays size={17} /> Generate monthly fees</button>} />
    <div className="metric-grid three-metrics">
      <Metric label="Outstanding balance" value={money(pending.reduce((n, f) => n + f.balance, 0))} note="Across all open fee records" icon={CircleDollarSign} tone="orange" />
      <Metric label="Overdue accounts" value={pending.filter((f) => f.status === "overdue").length} note="Past the configured grace period" icon={Clock3} tone="red" />
      <Metric label="Payments recorded" value={payments.length} note="Recent transactions" icon={Check} tone="green" />
    </div>
    <div className="panel directory-panel">
      <div className="tab-row">
        <button className={tab === "Pending fees" ? "active" : ""} onClick={() => setTab("Pending fees")}>Pending fees <span>{pending.length}</span></button>
        <button className={tab === "All fee records" ? "active" : ""} onClick={() => setTab("All fee records")}>All fee records <span>{fees.length}</span></button>
        <button className={tab === "Payment history" ? "active" : ""} onClick={() => setTab("Payment history")}>Payment history</button>
      </div>
      {tab !== "Payment history" ? visibleFees.length ? <div className="table-wrap"><table>
        <thead><tr><th>Student</th><th>Period</th><th>Due date</th><th>Fee</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{visibleFees.map((f) => <tr key={f._id}>
          <td><strong>{f.student?.name || "Student unavailable"}</strong><small className="table-sub">{f.student?.studentId || "—"}</small></td>
          <td>{f.period}</td><td>{date(f.dueDate)}</td><td>{money(f.amount)}</td><td>{money(f.paidAmount)}</td><td><strong>{money(f.balance)}</strong></td><td><Status value={f.status} /></td>
          <td><div className="row-actions">
            {f.balance > 0 && <><button className="btn btn-small btn-primary" onClick={() => recordPayment(f)}>Collect</button><button className="table-action" title="Send in-app fee reminder" aria-label="Send in-app fee reminder" onClick={async () => { try { await api(`/fees/${f._id}/reminder`, { method: "POST" }); notify("Fee reminder added to the student's notifications."); } catch (e) { notify((e as Error).message); } }}><Bell size={15} /></button></>}
            <button className="table-action delete-action" title="Delete fee and linked payment/reminder records" aria-label={`Delete ${f.period} fee`} onClick={() => removeFee(f)}><Trash2 size={15} /></button>
          </div></td>
        </tr>)}</tbody>
      </table></div> : <Empty title={tab === "Pending fees" ? "All fees are settled" : "No fee records"} text={tab === "Pending fees" ? "No outstanding fee balances found." : "Generated and registered fee records will appear here."} /> : payments.length ? <div className="table-wrap"><table>
        <thead><tr><th>Receipt</th><th>Student</th><th>Period</th><th>Payment date</th><th>Method</th><th>Amount</th><th>Actions</th></tr></thead>
        <tbody>{payments.map((p) => <tr key={p._id}>
          <td className="mono">{p.receiptNumber}</td><td><strong>{p.student?.name || "Student unavailable"}</strong><small className="table-sub">{p.student?.studentId || "—"}</small></td>
          <td>{p.fee?.period || "—"}</td><td>{date(p.paidAt)}</td><td>{p.method}</td><td><strong>{money(p.amount)}</strong></td>
          <td><div className="row-actions"><button className="table-action" title="Print or save receipt as PDF" aria-label="Print or save receipt" onClick={() => receipt(p)}><ArrowDownToLine size={16} /></button><button className="table-action delete-action" title="Delete payment and recalculate fee balance" aria-label={`Delete receipt ${p.receiptNumber}`} onClick={() => removePayment(p)}><Trash2 size={15} /></button></div></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No payments recorded" text="Confirmed payments will appear here." />}
    </div>
  </>;
}
function receipt(p: Payment) {
  const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
  const popup = window.open("", "_blank");
  if (!popup) return;
  popup.opener = null;
  const rows = [
    ["Receipt number", p.receiptNumber], ["Student", `${p.student?.name || "Member"} (${p.student?.studentId || ""})`],
    ["Billing period", p.fee?.period || "—"], ["Payment date", date(p.paidAt)], ["Payment method", p.method],
    ["Amount received", money(p.amount)], ["Transaction ID", p.transactionId || "—"],
  ];
  popup.document.write(`<!doctype html><html><head><title>${escape(p.receiptNumber)}</title><style>body{font:15px Arial,sans-serif;color:#1b2b45;margin:50px auto;max-width:620px}.receipt{border:1px solid #dfe5ee;border-radius:12px;padding:32px}.brand{color:#3867d8;font-weight:bold;letter-spacing:1px;font-size:12px}h1{font-size:25px;margin:12px 0 5px}.muted{color:#8290a4;font-size:13px}.row{display:flex;justify-content:space-between;padding:13px 0;border-bottom:1px solid #edf0f5;font-size:14px}.row b{font-weight:600}.amount{font-size:24px;color:#2d8a68}.print{margin-top:22px;padding:11px 16px;border:0;border-radius:7px;background:#3867d8;color:white;font-size:13px;cursor:pointer}@media print{body{margin:0}.receipt{border:0}.print{display:none}}</style></head><body><main class="receipt"><div class="brand">BALAJI LIBRARY</div><h1>Payment receipt</h1><p class="muted">Thank you. This receipt confirms a recorded library payment.</p>${rows.map(([label, value], i) => `<div class="row"><span>${escape(label)}</span><b class="${i === 5 ? "amount" : ""}">${escape(value)}</b></div>`).join("")}<button class="print" onclick="window.print()">Print / Save as PDF</button></main></body></html>`);
  popup.document.close();
}

function ReportsPage({ refresh, notify }: { refresh: number; notify: (message: string) => void }) {
  const [fees, setFees] = useState<Fee[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const load = useCallback(() => Promise.all([api<{ fees: Fee[] }>("/fees"), api<{ payments: Payment[] }>("/payments"), api<{ students: User[] }>("/students")]).then(([a, b, c]) => { setFees(a.fees); setPayments(b.payments); setStudents(c.students); }).catch((err) => notify((err as Error).message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const filteredPayments = payments.filter((p) => (!from || new Date(p.paidAt) >= new Date(from)) && (!to || new Date(p.paidAt) <= new Date(`${to}T23:59:59`)));
  const downloadCsv = () => {
    const rows = [["Receipt", "Student", "Student ID", "Period", "Date", "Method", "Amount"], ...filteredPayments.map((p) => [p.receiptNumber, p.student?.name, p.student?.studentId, p.fee?.period, new Date(p.paidAt).toISOString(), p.method, p.amount])];
    const csv = rows.map((row) => row.map((field) => `"${String(field ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "balaji-library-report.csv"; a.click(); URL.revokeObjectURL(a.href);
  };
  const removePayment = async (payment: Payment) => {
    if (!window.confirm(`Permanently delete receipt ${payment.receiptNumber} for ${money(payment.amount)}? The fee balance will be recalculated. This cannot be undone.`)) return;
    try { await api(`/payments/${payment._id}`, { method: "DELETE" }); notify("Payment deleted; fee balance recalculated."); load(); }
    catch (err) { notify((err as Error).message); }
  };
  return <><SectionHeading eyebrow="INSIGHTS & EXPORTS" title="Reports" description="Review collections and outstanding fees, with a CSV export for your records." action={<button className="btn btn-primary" onClick={downloadCsv}><ArrowDownToLine size={17} /> Export CSV</button>} /><div className="report-filters"><span>Payment date</span><input aria-label="From date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><span>to</span><input aria-label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} /><button className="text-button" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</button></div><div className="metric-grid three-metrics"><Metric label="Collections in period" value={money(filteredPayments.reduce((n, p) => n + p.amount, 0))} note={`${filteredPayments.length} recorded transactions`} icon={Wallet} tone="green" /><Metric label="Pending balance" value={money(fees.reduce((n, f) => n + f.balance, 0))} note="All unpaid / partial fee records" icon={CircleDollarSign} tone="orange" /><Metric label="Registered students" value={students.length} note={`${students.filter((s) => s.membershipActive).length} active memberships`} icon={Users} tone="blue" /></div><div className="panel report-panel"><div className="panel-heading"><div><h2>Collection report</h2><p>Payments within selected date range</p></div></div>{filteredPayments.length ? <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Student</th><th>Billing period</th><th>Date</th><th>Payment method</th><th>Amount</th><th>Actions</th></tr></thead><tbody>{filteredPayments.map((p) => <tr key={p._id}><td className="mono">{p.receiptNumber}</td><td>{p.student?.name || "—"}</td><td>{p.fee?.period || "—"}</td><td>{date(p.paidAt)}</td><td>{p.method}</td><td>{money(p.amount)}</td><td><button className="table-action delete-action" title="Delete payment and recalculate fee balance" aria-label={`Delete receipt ${p.receiptNumber}`} onClick={() => removePayment(p)}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div> : <Empty title="No payments in this range" text="Try widening the selected dates." />}</div></>;
}

function ReminderDeliveryReportPage({ notify }: { notify: (message: string) => void }) {
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (channel) params.set("channel", channel);
    if (status) params.set("status", status);
    setError("");
    api<{ reminders: ReminderRecord[] }>(`/reminders/report?${params.toString()}`)
      .then((data) => setReminders(data.reminders))
      .catch((err) => setError((err as Error).message));
  }, [channel, status]);
  useEffect(() => { load(); }, [load]);
  const remove = async (reminder: ReminderRecord) => {
    if (!window.confirm(`Permanently remove this ${reminder.channel} delivery attempt (${reminder.status})? It will disappear from the report. This cannot be undone.`)) return;
    try { await api(`/reminders/${reminder._id}`, { method: "DELETE" }); load(); }
    catch (err) { setError((err as Error).message); }
  };
  const removeAll = async () => {
    if (!window.confirm("Delete all reminder delivery history, including records outside the current filters? In-progress sends are protected. Deduplication records will remain so deleting history cannot resend the same reminder.")) return;
    try {
      const result = await api<{ deleted: number }>("/reminders", { method: "DELETE" });
      notify(`${result.deleted} reminder delivery records deleted.`);
      load();
    } catch (err) { setError((err as Error).message); }
  };
  const sent = reminders.filter((reminder) => reminder.status === "sent").length;
  const failed = reminders.filter((reminder) => reminder.status === "failed").length;
  const pending = reminders.filter((reminder) => reminder.status === "pending").length;
  return <>
    <SectionHeading eyebrow="DELIVERY AUDIT" title="Reminder deliveries" description="Review individual WhatsApp and email reminder attempts, outcomes, and Meta error codes." action={<div className="report-action-buttons"><button className="btn btn-secondary" onClick={load}>Refresh report</button><button className="btn btn-secondary" onClick={removeAll}>Delete all history</button></div>} />
    <div className="report-filters">
      <label>Channel<select aria-label="Reminder channel" value={channel} onChange={(event) => setChannel(event.target.value)}><option value="">All channels</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select></label>
      <label>Status<select aria-label="Reminder status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="pending">Pending</option></select></label>
      <span>Latest {reminders.length} attempts</span>
    </div>
    <div className="metric-grid three-metrics">
      <Metric label="Sent" value={sent} note="Provider accepted the request" icon={Check} tone="green" />
      <Metric label="Failed" value={failed} note="See provider error details below" icon={AlertCircle} tone="red" />
      <Metric label="Pending" value={pending} note="Delivery still in progress" icon={Clock3} tone="orange" />
    </div>
    <div className="panel report-panel">
      <div className="panel-heading"><div><h2>Reminder attempt history</h2><p>Each row is one student, fee, channel, and idempotent request attempt.</p></div></div>
      {error ? <div className="form-error">{error}</div> : reminders.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Student ID</th><th>Recipient</th><th>Fee period</th><th>Channel</th><th>Status</th><th>Attempted</th><th>Provider error</th><th>Actions</th></tr></thead><tbody>{reminders.map((reminder) => <tr key={reminder._id}><td>{reminder.student?.name || "Student record unavailable"}</td><td className="mono">{reminder.student?.studentId || "—"}</td><td>{reminder.channel === "email" ? reminder.recipientEmail || "—" : "—"}</td><td>{reminder.fee?.period || "—"}</td><td>{reminder.channel === "whatsapp" ? "WhatsApp" : "Email"}</td><td><Status value={reminder.status.toUpperCase()} /></td><td>{date(reminder.attemptedAt)}</td><td>{reminder.metaErrorCode ? `Meta #${reminder.metaErrorCode}: ` : ""}{reminder.metaErrorMessage || reminder.error || "—"}</td><td><button className="table-action delete-action" title="Delete delivery record" aria-label="Delete delivery record" onClick={() => remove(reminder)}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div> : <Empty title="No reminder attempts yet" text="Attempts will appear here after a scheduled or manual reminder run." />}
    </div>
  </>;
}

function AnnouncementsPage({ user, refresh, notify }: any) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const load = useCallback(() => api<{ notices: Notice[] }>("/notices").then((d) => setNotices(d.notices)).catch((e) => notify(e.message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const raw = Object.fromEntries(new FormData(form));
    try {
      const result = await api<{ deliverySummary: AnnouncementDeliverySummary }>("/notices", { method: "POST", body: JSON.stringify(raw) });
      form.reset();
      const summary = result.deliverySummary;
      const deliveryText = (channel: AnnouncementChannelSummary) => channel.configured
        ? `${channel.sent} sent, ${channel.failed} failed, ${channel.skipped} skipped`
        : "template not configured";
      const firstError = summary.email.errors[0] || summary.whatsapp.errors[0];
      notify(`Announcement published to the portal. Email: ${deliveryText(summary.email)}; WhatsApp: ${deliveryText(summary.whatsapp)}.${firstError ? ` ${firstError}` : ""}`);
      load();
    } catch (err) { notify((err as Error).message); }
  };
  const remove = async (notice: Notice) => {
    if (!window.confirm(`Delete "${notice.title}" from student dashboards? Messages already sent by email or WhatsApp cannot be recalled.`)) return;
    try { await api(`/notices/${notice._id}`, { method: "DELETE" }); notify("Announcement deleted."); load(); }
    catch (err) { notify((err as Error).message); }
  };
  const removeAll = async () => {
    if (!window.confirm("Delete all announcements from student dashboards? This cannot recall any email or WhatsApp messages already sent.")) return;
    try {
      const result = await api<{ deleted: number }>("/notices", { method: "DELETE" });
      notify(`${result.deleted} announcements deleted.`);
      load();
    } catch (err) { notify((err as Error).message); }
  };
  return <>
    <SectionHeading
      eyebrow="LIBRARY BULLETIN"
      title="Announcements"
      description={user.role === "admin" ? "Publish to student dashboards and send through configured email and WhatsApp templates." : "Important updates from your library."}
      action={user.role === "admin" ? <button className="btn btn-secondary" onClick={removeAll}>Delete all announcements</button> : undefined}
    />
    {user.role === "admin" && <form className="panel announcement-form" onSubmit={create}>
      <div><h2>Publish an update</h2><p>Visible in the student portal. External messages use separate approved announcement templates; WhatsApp requires recorded student consent.</p></div>
      <input name="title" placeholder="Announcement title" required maxLength={120} />
      <textarea name="message" rows={3} placeholder="Write your update…" required maxLength={900} />
      <button className="btn btn-primary"><Send size={16} /> Publish announcement</button>
    </form>}
    <div className="notice-feed">{notices.length ? notices.map((n) => <article className="panel feed-item" key={n._id}>
      <div className="feed-icon"><Bell size={19} /></div>
      <div><h2>{n.title}</h2><p>{n.message}</p><small>{date(n.createdAt)}</small>
        {user.role === "admin" && n.deliverySummary && <small className="announcement-delivery-summary">
          Email: {n.deliverySummary.email.configured ? `${n.deliverySummary.email.sent} sent · ${n.deliverySummary.email.failed} failed · ${n.deliverySummary.email.skipped} skipped` : "template not configured"};{" "}
          WhatsApp: {n.deliverySummary.whatsapp.configured ? `${n.deliverySummary.whatsapp.sent} sent · ${n.deliverySummary.whatsapp.failed} failed · ${n.deliverySummary.whatsapp.skipped} skipped` : "template not configured"}
          {n.deliverySummary.email.errors[0] && <span> Email detail: {n.deliverySummary.email.errors[0]}</span>}
          {n.deliverySummary.whatsapp.errors[0] && <span> WhatsApp detail: {n.deliverySummary.whatsapp.errors[0]}</span>}
        </small>}
      </div>
      {user.role === "admin" && <button className="table-action delete-action notice-delete" title="Delete announcement" aria-label="Delete announcement" onClick={() => remove(n)}><Trash2 size={15} /></button>}
    </article>) : <div className="panel"><Empty title="No announcements yet" text="New library updates will appear here." /></div>}</div>
  </>;
}

function AdminsPage({ refresh, notify }: any) {
  const [admins, setAdmins] = useState<User[]>([]);
  const load = useCallback(() => api<{ admins: User[] }>("/admins").then((d) => setAdmins(d.admins)).catch((e) => notify(e.message)), [notify]);
  useEffect(() => { load(); }, [load, refresh]);
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget;
    try { await api("/admins", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); form.reset(); notify("Administrator account created."); load(); } catch (err) { notify((err as Error).message); }
  };
  const toggle = async (admin: User) => { try { await api(`/admins/${admin.id}`, { method: "PATCH", body: JSON.stringify({ active: !admin.active }) }); load(); notify("Administrator account updated."); } catch (e) { notify((e as Error).message); } };
  const remove = async (admin: User) => {
    if (!window.confirm(`Permanently delete administrator account ${admin.name} (${admin.email})? This cannot be undone.`)) return;
    try { await api(`/admins/${admin.id}`, { method: "DELETE" }); notify("Administrator account permanently deleted."); load(); }
    catch (err) { notify((err as Error).message); }
  };
  return <><SectionHeading eyebrow="ACCESS CONTROL" title="Administrators" description="Manage trusted staff with access to library operations." /><div className="admin-layout"><form className="panel admin-create" onSubmit={create}><div className="panel-heading"><div><h2>Add administrator</h2><p>Credentials are never shown after creation.</p></div><div className="form-icon"><Shield size={18} /></div></div><div className="form-stack"><label>Full name<input name="name" required /></label><label>Email address<input name="email" type="email" required /></label><label>Temporary password<input name="password" type="password" minLength={12} required /><small>At least 12 characters</small></label><button className="btn btn-primary"><Plus size={16} /> Create account</button></div></form><div className="panel"><div className="panel-heading"><div><h2>Team members</h2><p>{admins.length} administrator accounts</p></div></div>{admins.length ? admins.map((a) => <div className="admin-row" key={a.id}><div className="avatar">{a.name[0]}</div><div className="admin-meta"><strong>{a.name}</strong><small>{a.email}</small></div><Status value={a.active ? "Active" : "Inactive"} /><button className="table-action" onClick={() => toggle(a)} title="Toggle access"><ArrowLeftRight size={16} /></button><button className="table-action delete-action" onClick={() => remove(a)} title="Permanently delete admin account"><Trash2 size={15} /></button></div>) : <Empty title="No administrators" />}</div></div></>;
}

function SettingsPage({ refresh, notify }: { refresh: number; notify: (s: string) => void }) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [integrations, setIntegrations] = useState<ReminderIntegrations | null>(null);
  const [sendingNow, setSendingNow] = useState(false);
  const [testingConnections, setTestingConnections] = useState(false);
  const [connectionChecks, setConnectionChecks] = useState<IntegrationChecks | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ settings: SettingsData; integrations: ReminderIntegrations }>("/settings").then((d) => { setSettings(d.settings); setIntegrations(d.integrations); }).catch((e) => setError(e.message)); }, [refresh]);
  if (error) return <div className="form-error">{error}</div>;
  if (!settings) return <div className="page-skeleton" />;
  const scheduledReminderStatus = settings.oneTimeReminderDate
    ? `Reminder cycle starts on ${new Date(`${settings.oneTimeReminderDate}T00:00:00`).toLocaleDateString("en-IN")} at ${(() => {
      const [hourText, minute] = (settings.oneTimeReminderTime || "09:00").split(":");
      const hour = Number(hourText);
      return `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"} IST`;
    })()} and stays active until cleared.`
    : "No date-based reminder cycle is scheduled.";
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget));
    try { await api("/settings", { method: "PATCH", body: JSON.stringify({ ...data, seatCapacity: Number(data.seatCapacity), gracePeriodDays: Number(data.gracePeriodDays) }) }); notify("Library settings saved."); }
    catch (err) { notify((err as Error).message); }
  };
  const saveReminders = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const update = {
      remindersEnabled: formData.has("remindersEnabled"),
      whatsappRemindersEnabled: formData.has("whatsappRemindersEnabled"),
      emailRemindersEnabled: formData.has("emailRemindersEnabled"),
      oneTimeReminderDate: String(formData.get("oneTimeReminderDate") || ""),
      oneTimeReminderTime: String(formData.get("oneTimeReminderTime") || "09:00"),
      whatsappTemplateName: String(formData.get("whatsappTemplateName") || ""),
      whatsappTemplateLanguage: String(formData.get("whatsappTemplateLanguage") || ""),
      whatsappTemplateDraft: String(formData.get("whatsappTemplateDraft") || ""),
      whatsappTemplateParameterFormat: String(formData.get("whatsappTemplateParameterFormat") || "positional") as "positional" | "named",
      whatsappAnnouncementTemplateName: String(formData.get("whatsappAnnouncementTemplateName") || ""),
      whatsappAnnouncementTemplateLanguage: String(formData.get("whatsappAnnouncementTemplateLanguage") || ""),
      whatsappAnnouncementParameterFormat: String(formData.get("whatsappAnnouncementParameterFormat") || "positional") as "positional" | "named",
      emailReminderSubject: String(formData.get("emailReminderSubject") || ""),
      emailReminderBody: String(formData.get("emailReminderBody") || ""),
    };
    try {
      const result = await api<{ settings: SettingsData; integrations: ReminderIntegrations }>("/settings", { method: "PATCH", body: JSON.stringify(update) });
      setSettings(result.settings);
      setIntegrations(result.integrations);
      notify("Automatic reminder settings saved.");
    } catch (err) { notify((err as Error).message); }
  };
  const sendReminderNow = async () => {
    setSendingNow(true);
    try {
      const result = await api<ImmediateReminderResult>("/reminders/send-now", {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      const missing = [
        !result.whatsappConfigured && "WhatsApp credentials/Phone Number ID are missing",
        result.whatsappConfigured && !result.whatsappEnabled && "WhatsApp reminders are disabled in Settings",
        !result.emailConfigured && "Email setup is required",
        result.emailConfigured && !result.emailEnabled && "Email reminders are disabled in Settings",
      ].filter(Boolean);
      notify(`Sent: ${result.whatsappSent} WhatsApp, ${result.emailSent} email; ${result.dashboardNotices} student dashboard notices. ${result.skipped} skipped (${result.skippedNoConsent} without WhatsApp consent, ${result.skippedNoWhatsAppNumber} without WhatsApp number, ${result.skippedNoEmailAddress} without email), ${result.failed} failed.${missing.length ? ` ${missing.join("; ")}.` : ""}`);
    } catch (err) { notify((err as Error).message); }
    finally { setSendingNow(false); }
  };
  const testConnections = async () => {
    setTestingConnections(true);
    setConnectionChecks(null);
    try {
      const result = await api<IntegrationChecks>("/reminders/test-connections", { method: "POST" });
      setConnectionChecks(result);
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setTestingConnections(false);
    }
  };
  const setReminderTimePart = (part: "hour" | "minute" | "period", value: string) => {
    const [hourText, minuteText] = (settings.oneTimeReminderTime || "09:00").split(":");
    const hour24 = Number(hourText);
    let hour12 = hour24 % 12 || 12;
    let minute = minuteText;
    let period = hour24 < 12 ? "AM" : "PM";
    if (part === "hour") hour12 = Number(value);
    if (part === "minute") minute = value;
    if (part === "period") period = value;
    const nextHour = hour12 % 12 + (period === "PM" ? 12 : 0);
    setSettings({ ...settings, oneTimeReminderTime: `${String(nextHour).padStart(2, "0")}:${minute}` });
  };
  const [reminderHourText, reminderMinute] = (settings.oneTimeReminderTime || "09:00").split(":");
  const reminderHour = Number(reminderHourText);
  const reminderHour12 = reminderHour % 12 || 12;
  const reminderPeriod = reminderHour < 12 ? "AM" : "PM";
  const savePackage = async (index: number, field: string, value: string) => {
    const updated = settings.packages.map((p, i) => i === index ? { ...p, [field]: field === "price" ? Number(value) : value } : p);
    setSettings({ ...settings, packages: updated });
  };
  const savePackages = async (packages = settings.packages) => {
    try {
      const result = await api<{ settings: SettingsData }>("/settings", { method: "PATCH", body: JSON.stringify({ packages }) });
      setSettings(result.settings);
      notify("Membership packages saved.");
    } catch (e) { notify((e as Error).message); }
  };
  const removePackage = async (index: number) => {
    const pkg = settings.packages[index];
    if (settings.packages.length <= 1) { notify("At least one membership package must remain."); return; }
    if (!window.confirm(`Delete the "${pkg.name}" package? It cannot be removed while any student is assigned to it.`)) return;
    await savePackages(settings.packages.filter((_, packageIndex) => packageIndex !== index));
  };
  return <>
    <SectionHeading eyebrow="WORKSPACE CONFIGURATION" title="Settings" description="Configure library details, seating capacity, and membership pricing." />
    <form className="panel settings-panel" onSubmit={save}>
      <div className="panel-heading"><div><h2>Library details</h2><p>Contact details shown to your team and students.</p></div><div className="form-icon"><Settings size={18} /></div></div>
      <div className="form-grid">
        <label>Library name<input name="libraryName" defaultValue={settings.libraryName} required /></label>
        <label>Contact number<input name="contact" defaultValue={settings.contact} /></label>
        <label className="full-field">Library address<input name="address" defaultValue={settings.address} /></label>
        <label>Total seat capacity<input name="seatCapacity" type="number" min="1" max="500" defaultValue={settings.seatCapacity} required /></label>
        <label>Grace period (days)<input name="gracePeriodDays" type="number" min="0" max="60" defaultValue={settings.gracePeriodDays} required /></label>
      </div>
      <div className="settings-submit"><span>Changes are saved to the library configuration.</span><button className="btn btn-primary">Save details</button></div>
    </form>
    <div className="panel settings-panel">
      <div className="panel-heading"><div><h2>Membership packages</h2><p>Set the names, monthly rates, and seating type.</p></div><CircleDollarSign size={19} className="muted-icon" /></div>
      {settings.packages.map((p, i) => <div className="package-edit" key={`${p.name}-${i}`}>
        <label>Package name<input value={p.name} onChange={(e) => savePackage(i, "name", e.target.value)} /></label>
        <label>Monthly fee<input type="number" min="0" value={p.price} onChange={(e) => savePackage(i, "price", e.target.value)} /></label>
        <label>Seat type<input value={p.seatType} onChange={(e) => savePackage(i, "seatType", e.target.value)} /></label>
        <button type="button" className="table-action delete-action package-delete" title={`Delete ${p.name} package`} aria-label={`Delete ${p.name} package`} onClick={() => removePackage(i)}><Trash2 size={15} /></button>
      </div>)}
      <div className="settings-submit"><span>Changing a package does not create or alter past payment records.</span><button className="btn btn-primary" onClick={() => savePackages()}>Save packages</button></div>
    </div>
    <form className="panel settings-panel" onSubmit={saveReminders}>
      <div className="panel-heading"><div><h2>Reminders & messaging</h2><p>Fee reminders repeat every three days until paid; announcement templates are configured separately below.</p></div><Clock3 size={19} className="muted-icon" /></div>
      <div className="reminder-integrations">
        <div><strong>WhatsApp Business</strong><span className={integrations?.whatsappConfigured ? "integration-ready" : "integration-pending"}>{integrations?.whatsappConfigured ? "Configured" : "Setup required"} · {settings.whatsappRemindersEnabled ? "Enabled" : "Disabled"}</span></div>
        <div><strong>Email (EmailJS)</strong><span className={integrations?.emailConfigured ? "integration-ready" : "integration-pending"}>{integrations?.emailConfigured ? "Configured" : "Setup required"} · {settings.emailRemindersEnabled ? "Enabled" : "Disabled"}</span></div>
        <div><strong>Announcement email</strong><span className={integrations?.announcementEmailConfigured ? "integration-ready" : "integration-pending"}>{integrations?.announcementEmailConfigured ? "Template configured" : "Set EMAILJS_ANNOUNCEMENT_TEMPLATE_ID in Render"}</span></div>
        <div><strong>Announcement WhatsApp</strong><span className={integrations?.announcementWhatsAppConfigured ? "integration-ready" : "integration-pending"}>{integrations?.announcementWhatsAppConfigured ? "Template configured" : "Approved template setup required"}</span></div>
      </div>
      <div className="integration-test-row">
        <button type="button" className="btn btn-secondary" onClick={testConnections} disabled={testingConnections}>
          <Check size={15} /> {testingConnections ? "Testing connections…" : "Test provider connections"}
        </button>
        <small>Checks Meta token access to the configured phone number and EmailJS API reachability without sending a message.</small>
      </div>
      {connectionChecks && <div className="integration-test-results">
        <p className={connectionChecks.whatsapp.ok ? "integration-ready" : "integration-pending"}><strong>WhatsApp:</strong> {connectionChecks.whatsapp.message}</p>
        <p className={connectionChecks.email.ok ? "integration-ready" : "integration-pending"}><strong>Email:</strong> {connectionChecks.email.message}</p>
      </div>}
      <div className="reminder-date-row">
        <label className="one-time-reminder">Reminder cycle start date
          <div className="reminder-schedule-inputs">
            <input name="oneTimeReminderDate" type="date" min={localDateInput()} value={settings.oneTimeReminderDate || ""} onChange={(event) => setSettings((current) => current ? { ...current, oneTimeReminderDate: event.target.value } : current)} />
            <div className="reminder-time-select">
              <select aria-label="Reminder hour" value={reminderHour12} onChange={(event) => setReminderTimePart("hour", event.target.value)}>
                {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <option key={hour} value={hour}>{hour}</option>)}
              </select>
              <span>:</span>
              <select aria-label="Reminder minute" value={reminderMinute} onChange={(event) => setReminderTimePart("minute", event.target.value)}>
                {Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0")).map((minute) => <option key={minute} value={minute}>{minute}</option>)}
              </select>
              <select aria-label="AM or PM" value={reminderPeriod} onChange={(event) => setReminderTimePart("period", event.target.value)}>
                <option>AM</option><option>PM</option>
              </select>
            </div>
            <input type="hidden" name="oneTimeReminderTime" value={settings.oneTimeReminderTime || "09:00"} />
          </div>
          <small>{scheduledReminderStatus} The automatic cycle sends every 3 days to active students with an unpaid/partially paid fee, and stops for each fee when paid. Time is India Standard Time. “Send reminder now” sends immediately, independently of this schedule.</small>
        </label>
        <button type="button" className="btn btn-secondary reminder-now-button" onClick={sendReminderNow} disabled={sendingNow}>
          <Send size={14} /> {sendingNow ? "Sending…" : "Send reminder now"}
        </button>
      </div>
      <div className="reminder-template-grid">
        <section className="reminder-template">
          <h3>WhatsApp Business template</h3>
          <p>Use the exact parameter format selected below from your approved Meta template. Positional values must follow the template's variable order; named values are matched by name.</p>
          <label>Approved template name<input name="whatsappTemplateName" defaultValue={settings.whatsappTemplateName} required maxLength={512} pattern="[a-z0-9_]+" /></label>
          <label>Template language<input name="whatsappTemplateLanguage" defaultValue={settings.whatsappTemplateLanguage} required pattern="[a-z]{2,3}(_[A-Z]{2})?" placeholder="en or en_US" /><small>Enter the exact language code shown for the approved template.</small></label>
          <label>Template parameter format<select name="whatsappTemplateParameterFormat" defaultValue={settings.whatsappTemplateParameterFormat || "positional"}><option value="positional">Positional ({"{{1}}"}, {"{{2}}"}…)</option><option value="named">Named ({"{{student_name}}"}, {"{{due_amount}}"}…)</option></select></label>
          <label>Template draft<textarea name="whatsappTemplateDraft" defaultValue={settings.whatsappTemplateDraft} required maxLength={1024} rows={5} /></label>
          <small>For this positional template: {"{{1}}"} = student name, {"{{2}}"} = membership end date, {"{{3}}"} = outstanding balance. Other supported values include {"{{name}}"}, {"{{student_name}}"}, {"{{balance}}"}, {"{{due_amount}}"}, {"{{dueDate}}"}, and {"{{membershipEnd}}"}.</small>
        </section>
        <section className="reminder-template">
          <h3>Email message template</h3>
          <p>Email subject and message below are sent as edited. Newlines in the message are preserved.</p>
          <label>Email subject<input name="emailReminderSubject" defaultValue={settings.emailReminderSubject} required maxLength={200} /></label>
          <label>Email message<textarea name="emailReminderBody" defaultValue={settings.emailReminderBody} required maxLength={5000} rows={7} /></label>
          <small>Supported email placeholders: {"{{name}}"}, {"{{studentId}}"}, {"{{period}}"}, {"{{amount}}"}, {"{{balance}}"}, {"{{dueDate}}"}, and {"{{libraryName}}"}.</small>
        </section>
        <section className="reminder-template">
          <h3>Separate WhatsApp announcement template</h3>
          <p>Announcement delivery does not use or change the fee-reminder template. Create and approve a Meta template with four values: student name, title, message, and library name.</p>
          <label>Approved announcement template name<input name="whatsappAnnouncementTemplateName" defaultValue={settings.whatsappAnnouncementTemplateName} maxLength={512} pattern="[a-z0-9_]*" placeholder="balaji_library_announcement" /></label>
          <label>Announcement template language<input name="whatsappAnnouncementTemplateLanguage" defaultValue={settings.whatsappAnnouncementTemplateLanguage} pattern="[a-z]{2,3}(_[A-Z]{2})?" placeholder="en or en_US" /></label>
          <label>Announcement parameter format<select name="whatsappAnnouncementParameterFormat" defaultValue={settings.whatsappAnnouncementParameterFormat || "positional"}><option value="positional">Positional ({"{{1}}"} through {"{{4}}"})</option><option value="named">Named variables</option></select></label>
          <small>Positional order: {"{{1}}"} student name, {"{{2}}"} title, {"{{3}}"} message, {"{{4}}"} library name. Named order uses student_name, announcement_title, announcement_message, library_name.</small>
        </section>
        <section className="reminder-template">
          <h3>Separate EmailJS announcement template</h3>
          <p>Use your existing EmailJS service and credentials, but create a new template and set its ID as EMAILJS_ANNOUNCEMENT_TEMPLATE_ID in Render.</p>
          <small>Template parameters: to_email, student_name, announcement_title, announcement_message, library_name. The existing fee-reminder template remains unchanged.</small>
        </section>
      </div>
      <div className="reminder-options">
        <label className="reminder-option"><input type="checkbox" name="remindersEnabled" value="true" checked={settings.remindersEnabled} onChange={(event) => setSettings({ ...settings, remindersEnabled: event.target.checked })} /><span><strong>Enable automatic reminders</strong><small>The server checks for due reminders every minute. Fees are never marked paid by a reminder.</small></span></label>
        <label className="reminder-option"><input type="checkbox" name="whatsappRemindersEnabled" value="true" checked={settings.whatsappRemindersEnabled} onChange={(event) => setSettings({ ...settings, whatsappRemindersEnabled: event.target.checked })} /><span><strong>WhatsApp message</strong><small>Send to each student's saved WhatsApp number using an approved Meta message template.</small></span></label>
        <label className="reminder-option"><input type="checkbox" name="emailRemindersEnabled" value="true" checked={settings.emailRemindersEnabled} onChange={(event) => setSettings({ ...settings, emailRemindersEnabled: event.target.checked })} /><span><strong>Email notification</strong><small>Send to each student's registered email address.</small></span></label>
      </div>
      <div className="settings-submit"><span>WhatsApp delivery uses the approved Meta text; email uses the editable message above.</span><button className="btn btn-primary">Save reminder settings</button></div>
    </form>
    <PasswordForm notify={notify} />
  </>;
}
function PasswordForm({ notify }: { notify: (s: string) => void }) {
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setError(""); const form = e.currentTarget; const raw: any = Object.fromEntries(new FormData(form)); if (raw.newPassword !== raw.confirmPassword) { setError("New passwords do not match."); return; } try { await api("/auth/password", { method: "PATCH", body: JSON.stringify(raw) }); form.reset(); notify("Password updated."); } catch (err) { setError((err as Error).message); } };
  return <form className="panel settings-panel" onSubmit={submit}><div className="panel-heading"><div><h2>Security</h2><p>Update your administrator password.</p></div><KeyRound size={19} className="muted-icon" /></div><div className="form-grid"><label>Current password<input name="currentPassword" type="password" required /></label><label>New password<input name="newPassword" type="password" minLength={12} required /></label><label>Confirm new password<input name="confirmPassword" type="password" minLength={12} required /></label></div>{error && <div className="form-error">{error}</div>}<div className="settings-submit"><span>Use at least 12 characters.</span><button className="btn btn-primary">Update password</button></div></form>;
}

function ProfilePage({ user }: { user: User }) {
  const details = [
    ["Email address", user.email],
    ["Mobile number", user.mobile],
    ["WhatsApp number", user.whatsappNumber],
    ["Father's name", user.fatherName],
    ["Address", user.address],
    ["Emergency contact", user.emergencyContact],
  ];
  return <><SectionHeading eyebrow="YOUR MEMBERSHIP" title="My profile" description="Your personal and library membership details. This page is view-only; contact library staff to request a change." /><div className="profile-layout"><section className="panel profile-form"><div className="profile-hero"><StudentAvatar student={user} large /><div><h2>{user.name}</h2><span className="mono">{user.studentId}</span></div><Status value={user.membershipActive ? "Active" : "Inactive"} /></div><div className="profile-readonly-grid">{details.map(([label, value]) => <div className="profile-readonly-item" key={label}><span>{label}</span><strong>{value || "—"}</strong></div>)}</div><div className="form-hint">Need a correction? Please contact the library administrator. Students cannot edit account details or passwords.</div></section><div className="profile-aside"><div className="panel membership-panel"><div className="eyebrow">MEMBERSHIP DETAILS</div><h2>{user.packageName || "Library member"}</h2><p>Monthly membership</p><div className="membership-price">{money(user.monthlyFee)}<small> / month</small></div><div className="detail-line"><span>Assigned seat</span><strong>{user.seatNumber || "Flexible"}</strong></div><div className="detail-line"><span>Seat type</span><strong>{user.seatType || "flexible"}</strong></div><div className="detail-line"><span>Started</span><strong>{date(user.membershipStart)}</strong></div><div className="detail-line"><span>Membership status</span><Status value={user.membershipActive ? "Active" : "Inactive"} /></div></div></div></div></>;
}
function StudentFees({ refresh }: { refresh: number }) {
  const [fees, setFees] = useState<Fee[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  useEffect(() => { Promise.all([api<{ fees: Fee[] }>("/fees"), api<{ payments: Payment[] }>("/payments")]).then(([f, p]) => { setFees(f.fees); setPayments(p.payments); }); }, [refresh]);
  return <><SectionHeading eyebrow="MEMBERSHIP BILLING" title="Fee history" description="Your monthly membership charges and confirmed payments." /><div className="metric-grid three-metrics"><Metric label="Total due" value={money(fees.reduce((n, f) => n + f.balance, 0))} note="Outstanding balance" icon={CircleDollarSign} tone="orange" /><Metric label="Paid so far" value={money(payments.reduce((n, p) => n + p.amount, 0))} note="Recorded payments" icon={Check} tone="green" /><Metric label="Fee records" value={fees.length} note="Monthly billing history" icon={CalendarDays} tone="blue" /></div><div className="panel directory-panel"><div className="panel-heading"><div><h2>Monthly fee records</h2><p>Payment status updates only when a payment is recorded.</p></div></div>{fees.length ? <div className="table-wrap"><table><thead><tr><th>Period</th><th>Due date</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{fees.map((f) => <tr key={f._id}><td><strong>{f.period}</strong></td><td>{date(f.dueDate)}</td><td>{money(f.amount)}</td><td>{money(f.paidAmount)}</td><td>{money(f.balance)}</td><td><Status value={f.status} /></td></tr>)}</tbody></table></div> : <Empty title="No monthly fee records" />}</div><div className="panel directory-panel recent-panel"><div className="panel-heading"><div><h2>Payment receipts</h2><p>Receipts for your confirmed transactions</p></div></div>{payments.length ? <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Amount</th><th /></tr></thead><tbody>{payments.map((p) => <tr key={p._id}><td className="mono">{p.receiptNumber}</td><td>{date(p.paidAt)}</td><td>{p.method}</td><td>{money(p.amount)}</td><td><button className="table-action" onClick={() => receipt(p)} title="Download receipt"><ArrowDownToLine size={16} /></button></td></tr>)}</tbody></table></div> : <Empty title="No receipts yet" text="Recorded payments will be listed here." />}</div></>;
}

export default App;
