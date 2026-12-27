import { useEffect, useState } from 'react';
import ApperIcon from '@/components/ApperIcon';
import { adminApiRequest } from '@/services/posBackend';

const dateInput = (value) => value ? String(value).slice(0, 10) : '';
const isoToday = () => new Date().toISOString().slice(0, 10);
const money = (value, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));

export default function PlatformAdminPanel({ session, onClose }) {
  const [shops, setShops] = useState([]);
  const [summary, setSummary] = useState({});
  const [plans, setPlans] = useState([]);
  const [audit, setAudit] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState({ email: '', name: '', password: '', shopName: '', plan: 'Basic', endsAt: '', upgradeUrl: '', serviceEmailConsent: false });
  const [planDraft, setPlanDraft] = useState({ name: '', feeAmount: '499', billingInterval: 'monthly', trialDays: '0', graceDays: '3', terms: '' });
  const [notification, setNotification] = useState({ kind: 'service', title: '', message: '', all: true, shopIds: [] });
  const serviceReady = Boolean(import.meta.env.VITE_POS_ADMIN_API_URL);

  const load = async () => {
    if (!serviceReady) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const shopResult = await adminApiRequest('/admin/shops', session);
      setShops(shopResult.shops || []);
      const [summaryResult, planResult, auditResult] = await Promise.allSettled([
        adminApiRequest('/admin/summary', session),
        adminApiRequest('/admin/plans', session),
        adminApiRequest('/admin/audit', session),
      ]);
      if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value.totals || {});
      if (planResult.status === 'fulfilled') setPlans(planResult.value.plans || []);
      if (auditResult.status === 'fulfilled') setAudit(auditResult.value.entries || []);
      if ([summaryResult, planResult, auditResult].some((result) => result.status === 'rejected')) {
        setError('Shop records loaded. Summary, plans, or audit actions need the latest admin API deployment.');
      }
    } catch (requestError) { setError(requestError.message || 'Could not load platform data.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [serviceReady, session?.access_token]);

  const createAccount = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await adminApiRequest('/admin/shops', session, { method: 'POST', body: JSON.stringify(draft) });
      setDraft({ email: '', name: '', password: '', shopName: '', plan: 'Basic', endsAt: '', upgradeUrl: '', serviceEmailConsent: false });
      setNotice('Customer account and shop created with a permanent Shop ID.');
      await load();
    } catch (requestError) { setError(requestError.message || 'Could not create shop.'); }
    finally { setBusy(false); }
  };

  const saveShop = async (shop, form) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await adminApiRequest(`/admin/shops/${encodeURIComponent(shop.id)}`, session, { method: 'PATCH', body: JSON.stringify(form) });
      setNotice(`Shop and subscription updated for ${shop.name}.`); await load();
    } catch (requestError) { setError(requestError.message || 'Could not update shop.'); }
    finally { setBusy(false); }
  };

  const setActive = async (shop, active) => {
    setBusy(true); setError('');
    try {
      await adminApiRequest(`/admin/users/${encodeURIComponent(shop.owner_user_id)}/activation`, session, { method: 'PATCH', body: JSON.stringify({ active }) });
      setNotice(`${shop.owner?.email || shop.name} ${active ? 'activated' : 'suspended'}.`); await load();
    } catch (requestError) { setError(requestError.message || 'Could not change access.'); }
    finally { setBusy(false); }
  };

  const recordPayment = async (shop, payment) => {
    setBusy(true); setError('');
    try {
      await adminApiRequest(`/admin/shops/${encodeURIComponent(shop.id)}/payments`, session, { method: 'POST', body: JSON.stringify(payment) });
      setNotice(`Payment recorded and subscription renewed for ${shop.name}.`); await load();
    } catch (requestError) { setError(requestError.message || 'Could not record payment.'); }
    finally { setBusy(false); }
  };

  const createPlan = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await adminApiRequest('/admin/plans', session, { method: 'POST', body: JSON.stringify({ ...planDraft, feeAmount: Number(planDraft.feeAmount), trialDays: Number(planDraft.trialDays), graceDays: Number(planDraft.graceDays) }) });
      setPlanDraft({ name: '', feeAmount: '499', billingInterval: 'monthly', trialDays: '0', graceDays: '3', terms: '' });
      setNotice('Subscription plan saved.'); await load();
    } catch (requestError) { setError(requestError.message || 'Could not save plan.'); }
    finally { setBusy(false); }
  };

  const sendNotification = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await adminApiRequest('/admin/notifications', session, { method: 'POST', body: JSON.stringify(notification) });
      setNotice(`Notification sent to ${result.recipientCount} shop(s).`);
      setNotification({ kind: 'service', title: '', message: '', all: true, shopIds: [] });
      await load();
    } catch (requestError) { setError(requestError.message || 'Could not send notification.'); }
    finally { setBusy(false); }
  };

  return <section className="space-y-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6" aria-label="Platform administration">
    <header className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><ApperIcon name="ShieldCheck" size={21} /></div><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Owner only</p><h2 className="text-xl font-bold sm:text-2xl">Platform and subscriptions</h2><p className="mt-1 text-sm text-muted-foreground">Manage customer shops and subscription access. Shop sales remain private to each shop.</p></div></div><div className="flex gap-2"><button type="button" onClick={load} disabled={loading} aria-label="Refresh platform data" className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-accent"><ApperIcon name="RefreshCw" size={16} /></button><button type="button" onClick={onClose} className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-accent"><ApperIcon name="X" size={16} />Close</button></div></header>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">{notice}</p>}
    {!serviceReady && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">Owner services are not connected yet. Deploy the secure admin service to enable account controls.</p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{[['Shops', summary.shops], ['Active', summary.activeShops], ['Due / overdue', summary.due], ['Payments received', money(summary.paymentsReceived, summary.currency || 'INR')]].map(([label, value]) => <div key={label} className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-bold">{loading ? '…' : value ?? 0}</p></div>)}</div>
    <div className="grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-muted/50 p-3 text-sm">Pending approval <b className="float-right">{summary.pendingApproval ?? 0}</b></div><div className="rounded-lg bg-muted/50 p-3 text-sm">Suspended <b className="float-right">{summary.suspended ?? 0}</b></div><div className="rounded-lg bg-muted/50 p-3 text-sm">Expired <b className="float-right">{summary.expired ?? 0}</b></div></div>

    <form onSubmit={createAccount} className="space-y-3 rounded-xl border border-border p-4">
      <div><h3 className="font-semibold">Create a shop account</h3><p className="mt-1 text-xs text-muted-foreground">Only the platform owner can create shop logins. The system assigns a unique permanent Shop ID.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Customer name"><input required maxLength="120" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} /></Field>
        <Field label="Email"><input required type="email" autoComplete="off" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} className={inputClass} /></Field>
        <Field label="Temporary password"><input required minLength="8" type="password" autoComplete="new-password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} className={inputClass} /></Field>
        <Field label="Shop name"><input required maxLength="120" value={draft.shopName} onChange={(e) => setDraft({ ...draft, shopName: e.target.value })} className={inputClass} /></Field>
        <Field label="Plan"><select value={draft.plan} onChange={(e) => setDraft({ ...draft, plan: e.target.value })} className={inputClass}><option>Basic</option>{plans.filter((p) => p.name !== 'Basic' && p.active).map((p) => <option key={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Subscription ends"><input required type="date" min={isoToday()} value={draft.endsAt} onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })} className={inputClass} /></Field>
        <Field label="Initial fee (INR)"><input type="number" min="0" step="0.01" value={draft.feeAmount || ''} onChange={(e) => setDraft({ ...draft, feeAmount: e.target.value })} className={inputClass} /></Field>
        <Field label="Initial payment status"><select value={draft.paymentStatus || 'trial'} onChange={(e) => setDraft({ ...draft, paymentStatus: e.target.value })} className={inputClass}><option value="trial">Trial</option><option value="due">Due</option><option value="paid">Paid</option></select></Field>
        <Field label="Approval state"><select value={draft.accountStatus || 'active'} onChange={(e) => setDraft({ ...draft, accountStatus: e.target.value })} className={inputClass}><option value="active">Active</option><option value="pending_approval">Pending approval</option></select></Field>
        <Field label="Renewal / upgrade link"><input type="url" value={draft.upgradeUrl} onChange={(e) => setDraft({ ...draft, upgradeUrl: e.target.value })} placeholder="https://…" className={inputClass} /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm"><input required type="checkbox" checked={draft.serviceEmailConsent} onChange={(e) => setDraft({ ...draft, serviceEmailConsent: e.target.checked })} className="mt-1" /><span>Customer agreed to subscription service emails and I recorded consent.</span></label>
      <button disabled={busy || !serviceReady} className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"><ApperIcon name="UserPlus" size={16} />{busy ? 'Saving…' : 'Create shop account'}</button>
    </form>

    <form onSubmit={createPlan} className="space-y-3 rounded-xl border border-border p-4"><div><h3 className="font-semibold">Subscription plans</h3><p className="text-xs text-muted-foreground">{plans.length} plans currently configured</p></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5"><input required placeholder="Plan name" value={planDraft.name} onChange={(e) => setPlanDraft({ ...planDraft, name: e.target.value })} className={inputClass} /><input required type="number" min="0" step="0.01" placeholder="Fee" value={planDraft.feeAmount} onChange={(e) => setPlanDraft({ ...planDraft, feeAmount: e.target.value })} className={inputClass} /><select value={planDraft.billingInterval} onChange={(e) => setPlanDraft({ ...planDraft, billingInterval: e.target.value })} className={inputClass}><option value="monthly">Monthly</option><option value="annual">Annual</option><option value="custom">Custom</option></select><input type="number" min="0" max="365" value={planDraft.trialDays} onChange={(e) => setPlanDraft({ ...planDraft, trialDays: e.target.value })} aria-label="Trial days" className={inputClass} /><input type="number" min="0" max="90" value={planDraft.graceDays} onChange={(e) => setPlanDraft({ ...planDraft, graceDays: e.target.value })} aria-label="Grace days" className={inputClass} /></div><input placeholder="Terms (optional)" value={planDraft.terms} onChange={(e) => setPlanDraft({ ...planDraft, terms: e.target.value })} className={inputClass} /><button disabled={busy || !serviceReady} className="rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-secondary-foreground">Add plan</button><div className="flex flex-wrap gap-2">{plans.map((plan) => <span key={plan.id} className="rounded-full border border-border px-3 py-1 text-xs">{plan.name} · {money(plan.fee_amount, plan.currency)} / {plan.billing_interval} · {plan.grace_days} grace days</span>)}</div></form>

    <form onSubmit={sendNotification} className="space-y-3 rounded-xl border border-border p-4"><div><h3 className="font-semibold">Send shop notification or offer</h3><p className="text-xs text-muted-foreground">Choose all active shops or selected shops.</p></div><div className="grid gap-2 sm:grid-cols-3"><select value={notification.kind} onChange={(e) => setNotification({ ...notification, kind: e.target.value })} className={inputClass}><option value="service">Service notice</option><option value="offer">Offer</option></select><input required maxLength="160" placeholder="Title" value={notification.title} onChange={(e) => setNotification({ ...notification, title: e.target.value })} className={inputClass} /><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notification.all} onChange={(e) => setNotification({ ...notification, all: e.target.checked })} />All active shops</label></div><textarea required maxLength="4000" rows="3" placeholder="Message" value={notification.message} onChange={(e) => setNotification({ ...notification, message: e.target.value })} className="w-full rounded-lg border border-input bg-background p-3 text-sm" />{!notification.all && <div className="flex flex-wrap gap-2">{shops.filter((shop) => shop.account_status === 'active').map((shop) => <label key={shop.id} className="flex items-center gap-2 rounded border border-border px-2 py-1 text-xs"><input type="checkbox" checked={notification.shopIds.includes(shop.id)} onChange={(e) => setNotification({ ...notification, shopIds: e.target.checked ? [...notification.shopIds, shop.id] : notification.shopIds.filter((id) => id !== shop.id) })} />{shop.name}</label>)}</div>}<button disabled={busy || !serviceReady} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Send notification</button></form>

    <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="font-semibold">Shop accounts and subscriptions</h3><span className="text-xs text-muted-foreground">{shops.length} shops</span></div>{loading ? <p className="rounded-xl border border-border p-5 text-sm text-muted-foreground">Loading platform records…</p> : shops.length === 0 ? <p className="rounded-xl border border-border p-5 text-sm text-muted-foreground">No shops found.</p> : shops.map((shop) => <ShopSubscription key={shop.id} session={session} shop={shop} busy={busy} onSave={(form) => saveShop(shop, form)} onSetActive={(active) => setActive(shop, active)} onRecordPayment={(payment) => recordPayment(shop, payment)} />)}</div>
    <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer font-semibold">Recent platform audit history</summary>{audit.length ? <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">{audit.map((row) => <div key={row.id} className="rounded-lg bg-muted/40 p-2 text-xs"><b>{row.action}</b> · {row.shop_id || 'platform'} · {new Date(row.created_at).toLocaleString('en-IN')}</div>)}</div> : <p className="mt-2 text-sm text-muted-foreground">No owner actions recorded yet.</p>}</details>
  </section>;
}

const inputClass = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm';
function Field({ label, children }) { return <label className="text-sm">{label}{children}</label>; }

function ShopSubscription({ session, shop, busy, onSave, onSetActive, onRecordPayment }) {
  const sub = shop.subscription || {};
  const [form, setForm] = useState({ plan: sub.plan || 'Basic', status: sub.status || 'active', startsAt: dateInput(sub.starts_at) || isoToday(), endsAt: dateInput(sub.ends_at), upgradeUrl: sub.upgrade_url || '', serviceEmailConsent: Boolean(sub.service_email_consent_at), feeAmount: sub.fee_amount ?? 499, paymentStatus: sub.payment_status || 'untracked', graceDays: sub.grace_days ?? 3, accountStatus: shop.account_status || 'active' });
  const [payment, setPayment] = useState({ amount: String(sub.fee_amount ?? 499), periodStart: isoToday(), periodEnd: dateInput(sub.ends_at), paymentMethod: 'cash', reference: '', notes: '' });
  const [payments, setPayments] = useState([]);
  const [showPayments, setShowPayments] = useState(false);
  const serviceReady = Boolean(import.meta.env.VITE_POS_ADMIN_API_URL);
  useEffect(() => {
    setForm({ plan: sub.plan || 'Basic', status: sub.status || 'active', startsAt: dateInput(sub.starts_at) || isoToday(), endsAt: dateInput(sub.ends_at), upgradeUrl: sub.upgrade_url || '', serviceEmailConsent: Boolean(sub.service_email_consent_at), feeAmount: sub.fee_amount ?? 499, paymentStatus: sub.payment_status || 'untracked', graceDays: sub.grace_days ?? 3, accountStatus: shop.account_status || 'active' });
    setPayment((current) => ({ ...current, amount: String(sub.fee_amount ?? 499), periodEnd: dateInput(sub.ends_at) }));
  }, [sub.plan, sub.status, sub.starts_at, sub.ends_at, sub.upgrade_url, sub.service_email_consent_at, sub.fee_amount, sub.payment_status, sub.grace_days, shop.account_status]);
  const accountIsBanned = Boolean(shop.owner?.banned);
  const loadPayments = async () => {
    const result = await adminApiRequest(`/admin/shops/${encodeURIComponent(shop.id)}/payments`, { access_token: '' }).catch(() => null);
    return result;
  };
  return <form onSubmit={(event) => { event.preventDefault(); onSave(form); }} className="space-y-3 rounded-xl border border-border p-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{shop.name}</p><p className="mt-1 break-all text-xs text-muted-foreground">Shop ID: {shop.id}</p><p className="mt-1 text-sm text-muted-foreground">{shop.owner?.name || 'Customer'} · {shop.owner?.email || 'No email'} · {shop.account_status || 'active'} · {accountIsBanned ? 'Login suspended' : 'Login active'}</p></div><div className="flex gap-2"><button type="button" disabled={busy || !serviceReady} onClick={() => onSetActive(accountIsBanned)} className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-accent disabled:opacity-50"><ApperIcon name={accountIsBanned ? 'CircleCheck' : 'Ban'} size={15} />{accountIsBanned ? 'Reactivate' : 'Suspend'}</button><button type="button" disabled={busy || !serviceReady} onClick={() => setForm({ ...form, accountStatus: 'closed', status: 'expired' })} className="h-9 rounded-lg border border-destructive/40 px-3 text-xs font-semibold text-destructive disabled:opacity-50">Close shop</button></div></div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Plan"><input value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} className={inputClass} /></Field>
      <Field label="Fee"><input type="number" min="0" step="0.01" value={form.feeAmount} onChange={(e) => setForm({ ...form, feeAmount: Number(e.target.value) })} className={inputClass} /></Field>
      <Field label="Account state"><select value={form.accountStatus} onChange={(e) => setForm({ ...form, accountStatus: e.target.value })} className={inputClass}><option value="pending_approval">Pending approval</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="closed">Closed</option></select></Field>
      <Field label="Payment state"><select value={form.paymentStatus} onChange={(e) => setForm({ ...form, paymentStatus: e.target.value })} className={inputClass}><option value="trial">Trial</option><option value="paid">Paid</option><option value="due">Due</option><option value="overdue">Overdue</option><option value="cancelled">Cancelled</option><option value="untracked">Untracked</option></select></Field>
      <Field label="Subscription state"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}><option value="active">Active</option><option value="expired">Expired</option><option value="suspended">Suspended</option></select></Field>
      <Field label="Starts"><input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className={inputClass} /></Field>
      <Field label="Renewal date"><input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className={inputClass} /></Field>
      <Field label="Grace days"><input type="number" min="0" max="90" value={form.graceDays} onChange={(e) => setForm({ ...form, graceDays: Number(e.target.value) })} className={inputClass} /></Field>
      <Field label="Renewal link"><input type="url" value={form.upgradeUrl} onChange={(e) => setForm({ ...form, upgradeUrl: e.target.value })} className={inputClass} /></Field>
    </div>
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={form.serviceEmailConsent} onChange={(e) => setForm({ ...form, serviceEmailConsent: e.target.checked })} className="mt-0.5" /><span>Customer agreed to subscription and account service emails.</span></label>
    <div className="flex flex-wrap justify-end gap-2"><button disabled={busy || !serviceReady} className="h-9 rounded-lg bg-secondary px-3 text-sm font-semibold text-secondary-foreground">Save shop and subscription</button><button type="button" disabled={busy || !serviceReady} onClick={() => setShowPayments((value) => !value)} className="h-9 rounded-lg border border-border px-3 text-sm">Payment history</button></div>
    {showPayments && <PaymentSection session={session} shop={shop} current={payment} setPayment={setPayment} payments={payments} setPayments={setPayments} onRecord={onRecordPayment} busy={busy} />}
  </form>;
}

function PaymentSection({ session, shop, current, setPayment, payments, setPayments, onRecord, busy }) {
  const [loading, setLoading] = useState(false);
  const serviceReady = Boolean(import.meta.env.VITE_POS_ADMIN_API_URL);
  useEffect(() => {
    setLoading(true);
    adminApiRequest(`/admin/shops/${encodeURIComponent(shop.id)}/payments`, session).then((result) => setPayments(result.payments || [])).catch(() => {}).finally(() => setLoading(false));
  }, [shop.id]);
  return <div className="space-y-3 rounded-lg bg-muted/40 p-3"><p className="text-sm font-semibold">Record subscription payment</p><div className="grid gap-2 sm:grid-cols-3"><input type="number" required min="0.01" step="0.01" aria-label="Payment amount" value={current.amount} onChange={(e) => setPayment({ ...current, amount: e.target.value })} className={inputClass} /><select value={current.paymentMethod} onChange={(e) => setPayment({ ...current, paymentMethod: e.target.value })} className={inputClass}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select><input placeholder="Reference" value={current.reference} onChange={(e) => setPayment({ ...current, reference: e.target.value })} className={inputClass} /><input type="date" aria-label="Period start" value={current.periodStart} onChange={(e) => setPayment({ ...current, periodStart: e.target.value })} className={inputClass} /><input type="date" aria-label="Period end / renewal" value={current.periodEnd} onChange={(e) => setPayment({ ...current, periodEnd: e.target.value })} className={inputClass} /><input placeholder="Notes" value={current.notes} onChange={(e) => setPayment({ ...current, notes: e.target.value })} className={inputClass} /></div><button type="button" disabled={busy || !serviceReady} onClick={() => onRecord(shop, { ...current, amount: Number(current.amount) })} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">Record and renew</button>{loading ? <p className="text-xs">Loading history…</p> : <div className="max-h-40 space-y-1 overflow-y-auto">{payments.map((row) => <p key={row.id} className="text-xs">{new Date(row.paid_at).toLocaleDateString('en-IN')} · {money(row.amount, row.currency)} · {row.payment_method} {row.reference ? `· ${row.reference}` : ''}</p>)}</div>}</div>;
}
