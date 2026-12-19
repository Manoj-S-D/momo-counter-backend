import { useEffect, useState } from 'react';
import ApperIcon from '@/components/ApperIcon';
import { adminApiRequest } from '@/services/posBackend';

const dateInput = (value) => value ? String(value).slice(0, 10) : '';
const isoToday = () => new Date().toISOString().slice(0, 10);

export default function PlatformAdminPanel({ session, onClose }) {
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState({ email: '', name: '', password: '', shopName: '', plan: 'Basic', endsAt: '', upgradeUrl: '', serviceEmailConsent: false });
  const serviceReady = Boolean(import.meta.env.VITE_POS_ADMIN_API_URL);

  const loadShops = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await adminApiRequest('/admin/shops', session);
      setShops(result.shops || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (serviceReady) loadShops(); else setLoading(false); }, []);

  const createAccount = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminApiRequest('/admin/shops', session, { method: 'POST', body: JSON.stringify(draft) });
      setDraft({ email: '', name: '', password: '', shopName: '', plan: 'Basic', endsAt: '', upgradeUrl: '', serviceEmailConsent: false });
      setNotice('Customer account and shop created.');
      await loadShops();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const saveShop = async (shop, form) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminApiRequest(`/admin/shops/${encodeURIComponent(shop.id)}`, session, { method: 'PATCH', body: JSON.stringify(form) });
      setNotice(`Subscription updated for ${shop.name}.`);
      await loadShops();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (shop, active) => {
    setBusy(true);
    setError('');
    try {
      await adminApiRequest(`/admin/users/${encodeURIComponent(shop.owner_user_id)}/activation`, session, { method: 'PATCH', body: JSON.stringify({ active }) });
      setNotice(`${shop.owner?.email || shop.name} ${active ? 'activated' : 'deactivated'}.`);
      await loadShops();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6" aria-label="Platform administration">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><ApperIcon name="ShieldCheck" size={21} /></div><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Owner only</p><h2 className="text-xl font-bold sm:text-2xl">Customer accounts</h2><p className="mt-1 text-sm text-muted-foreground">Create shops, set subscription dates, and control sign-in access.</p></div></div>
        <div className="flex gap-2"><button type="button" onClick={loadShops} disabled={loading} className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-accent" aria-label="Refresh customer list"><ApperIcon name="RefreshCw" size={16} /></button><button type="button" onClick={onClose} className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-accent"><ApperIcon name="X" size={16} />Close</button></div>
      </header>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">{notice}</p>}
      {!serviceReady && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">Owner services are not connected yet. Account controls will be available after the secure admin service is deployed.</p>}
      <form onSubmit={createAccount} className="space-y-3 rounded-xl border border-border p-4">
        <div><h3 className="font-semibold">Add a customer</h3><p className="mt-1 text-xs text-muted-foreground">This creates their sign-in, shop, and first subscription.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">Customer name<input required maxLength="120" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
          <label className="text-sm">Email<input required type="email" autoComplete="off" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
          <label className="text-sm">Temporary password<input required minLength="8" type="password" autoComplete="new-password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /><span className="mt-1 block text-xs text-muted-foreground">Share it with the customer securely.</span></label>
          <label className="text-sm">Shop name<input required maxLength="120" value={draft.shopName} onChange={(e) => setDraft({ ...draft, shopName: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
          <label className="text-sm">Plan<input required maxLength="80" value={draft.plan} onChange={(e) => setDraft({ ...draft, plan: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
          <label className="text-sm">Subscription ends<input required type="date" min={isoToday()} value={draft.endsAt} onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
          <label className="text-sm sm:col-span-2 lg:col-span-3">Upgrade link (optional)<input type="url" value={draft.upgradeUrl} onChange={(e) => setDraft({ ...draft, upgradeUrl: e.target.value })} placeholder="https://…" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
        </div>
        <label className="flex items-start gap-2 text-sm"><input required type="checkbox" checked={draft.serviceEmailConsent} onChange={(e) => setDraft({ ...draft, serviceEmailConsent: e.target.checked })} className="mt-1" /><span>Customer has agreed to receive service emails about subscription renewals and account access. I have recorded their consent.</span></label>
        <button disabled={busy || !serviceReady} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"><ApperIcon name="UserPlus" size={16} />{busy ? 'Saving…' : 'Create customer account'}</button>
      </form>
      <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="font-semibold">Shops and subscriptions</h3><span className="text-xs text-muted-foreground">{shops.length} accounts</span></div>
        {loading ? <p className="rounded-xl border border-border p-5 text-sm text-muted-foreground">Loading customer accounts…</p> : shops.length === 0 ? <p className="rounded-xl border border-border p-5 text-sm text-muted-foreground">No customer shops yet.</p> : shops.map((shop) => <ShopSubscription key={shop.id} shop={shop} busy={busy} onSave={(form) => saveShop(shop, form)} onSetActive={(active) => setActive(shop, active)} />)}
      </div>
    </section>
  );
}

function ShopSubscription({ shop, busy, onSave, onSetActive }) {
  const sub = shop.subscription || {};
  const [form, setForm] = useState({ plan: sub.plan || 'Basic', status: sub.status || 'active', startsAt: dateInput(sub.starts_at) || isoToday(), endsAt: dateInput(sub.ends_at), upgradeUrl: sub.upgrade_url || '', serviceEmailConsent: Boolean(sub.service_email_consent_at) });
  useEffect(() => setForm({ plan: sub.plan || 'Basic', status: sub.status || 'active', startsAt: dateInput(sub.starts_at) || isoToday(), endsAt: dateInput(sub.ends_at), upgradeUrl: sub.upgrade_url || '', serviceEmailConsent: Boolean(sub.service_email_consent_at) }), [sub.plan, sub.status, sub.starts_at, sub.ends_at, sub.upgrade_url, sub.service_email_consent_at]);
  const accountIsBanned = Boolean(shop.owner?.banned);
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }} className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{shop.name}</p><p className="mt-1 text-sm text-muted-foreground">{shop.owner?.name || 'Customer'} · {shop.owner?.email || 'No email'} · {accountIsBanned ? 'Login deactivated' : 'Login active'}</p></div><button type="button" disabled={busy || !import.meta.env.VITE_POS_ADMIN_API_URL} onClick={() => onSetActive(accountIsBanned)} className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-accent disabled:opacity-50"><ApperIcon name={accountIsBanned ? 'CircleCheck' : 'Ban'} size={15} />{accountIsBanned ? 'Activate login' : 'Deactivate login'}</button></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-medium">Plan<input value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
        <label className="text-xs font-medium">Subscription status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"><option value="active">Active</option><option value="expired">Expired</option><option value="suspended">Suspended</option></select></label>
        <label className="text-xs font-medium">Starts<input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
        <label className="text-xs font-medium">Ends<input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
        <label className="text-xs font-medium">Upgrade link<input type="url" value={form.upgradeUrl} onChange={(e) => setForm({ ...form, upgradeUrl: e.target.value })} placeholder="Optional" className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
      </div>
      <label className="mt-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={form.serviceEmailConsent} onChange={(e) => setForm({ ...form, serviceEmailConsent: e.target.checked })} className="mt-0.5" /><span>Customer has agreed to receive subscription and account service emails. Uncheck to stop future emails.</span></label>
      <div className="mt-3 flex justify-end"><button disabled={busy || !import.meta.env.VITE_POS_ADMIN_API_URL} className="flex h-9 items-center gap-2 rounded-lg bg-secondary px-3 text-sm font-semibold text-secondary-foreground disabled:opacity-50"><ApperIcon name="Save" size={15} />Save subscription</button></div>
    </form>
  );
}
