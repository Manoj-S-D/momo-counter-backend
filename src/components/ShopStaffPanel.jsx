import { useEffect, useState } from 'react';
import { adminApiRequest } from '@/services/posBackend';

const permissionLabels = [
  ['create_orders', 'Create orders'],
  ['manage_orders', 'Edit orders'],
  ['manage_menu', 'Manage menu'],
  ['view_reports', 'View reports'],
  ['print_receipts', 'Print receipts'],
  ['manage_staff', 'Manage staff'],
  ['manage_payment_modes', 'Manage payment modes'],
  ['manage_profile', 'Manage shop profile'],
];

const permissionDefaults = {
  create_orders: true,
  manage_orders: false,
  manage_menu: false,
  view_reports: false,
  print_receipts: true,
};

export default function ShopStaffPanel({ session, shop, canManageStaff }) {
  const [staff, setStaff] = useState([]);
  const [draft, setDraft] = useState({ name: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    if (!shop?.id || !canManageStaff) return;
    setLoading(true);
    setError('');
    try { setStaff((await adminApiRequest(`/shop/${encodeURIComponent(shop.id)}/staff`, session)).staff || []); }
    catch (requestError) { setError(requestError.message || 'Could not load staff.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [shop?.id, canManageStaff]);

  const create = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await adminApiRequest(`/shop/${encodeURIComponent(shop.id)}/staff`, session, {
        method: 'POST',
        body: JSON.stringify({ ...draft, role: 'cashier' }),
      });
      setDraft({ name: '', email: '', password: '' });
      setNotice('Staff login created with order and receipt access.');
      await load();
    } catch (requestError) { setError(requestError.message || 'Could not create staff login.'); }
    finally { setBusy(false); }
  };

  const savePermissions = async (member, permissions, role) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await adminApiRequest(`/shop/${encodeURIComponent(shop.id)}/staff/${encodeURIComponent(member.id)}`, session, {
        method: 'PATCH',
        body: JSON.stringify({ role, permissions }),
      });
      setStaff((rows) => rows.map((row) => row.id === member.id ? result.staff : row));
      setNotice(`Permissions saved for ${member.user?.name || member.user?.email || 'staff'}.`);
    } catch (requestError) { setError(requestError.message || 'Could not save permissions.'); }
    finally { setBusy(false); }
  };

  const remove = async (member) => {
    if (!window.confirm(`Remove ${member.user?.email || 'this staff login'} from this shop?`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await adminApiRequest(`/shop/${encodeURIComponent(shop.id)}/staff/${encodeURIComponent(member.id)}`, session, { method: 'DELETE' });
      setStaff((rows) => rows.filter((row) => row.id !== member.id));
      setNotice('Staff access removed.');
    } catch (requestError) { setError(requestError.message || 'Could not remove staff access.'); }
    finally { setBusy(false); }
  };

  if (!canManageStaff) return null;
  return <section className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Staff access</h2><p className="text-xs text-muted-foreground">Staff can access only this shop. Permissions are checked by the backend.</p></div><button onClick={load} disabled={loading} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent">Refresh</button></div>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-success/10 p-3 text-sm">{notice}</p>}
    <form onSubmit={create} className="grid gap-2 rounded-xl bg-muted/40 p-3 sm:grid-cols-4">
      <input required maxLength="120" placeholder="Staff name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
      <input required type="email" placeholder="Staff email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
      <input required minLength="8" type="password" autoComplete="new-password" placeholder="Temporary password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
      <button disabled={busy} className="h-10 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : 'Add cashier'}</button>
    </form>
    {loading ? <p className="text-sm text-muted-foreground">Loading staff…</p> : staff.length === 0 ? <p className="text-sm text-muted-foreground">No staff logins are linked to this shop yet.</p> : <div className="space-y-3">{staff.filter((member) => member.role !== 'owner').map((member) => {
      const permissions = { ...permissionDefaults, ...(member.permissions || {}) };
      return <StaffPermissions key={member.id} member={member} permissions={permissions} busy={busy} onSave={(next, role) => savePermissions(member, next, role)} onRemove={() => remove(member)} />;
    })}</div>}
  </section>;
}

function StaffPermissions({ member, permissions, busy, onSave, onRemove }) {
  const [draft, setDraft] = useState(permissions);
  const [role, setRole] = useState(member.role);
  useEffect(() => { setDraft(permissions); setRole(member.role); }, [member.id, member.permissions, member.role]);
  return <div className="rounded-xl border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{member.user?.name || 'Staff user'}</p><p className="text-xs text-muted-foreground">{member.user?.email || member.user_id}</p></div><div className="flex items-center gap-2"><select value={role} onChange={(event) => setRole(event.target.value)} aria-label="Staff role" className="h-9 rounded border border-input bg-background px-2 text-xs"><option value="cashier">Cashier</option><option value="admin">Shop admin</option></select><button disabled={busy} onClick={onRemove} className="rounded border border-destructive/40 px-3 py-2 text-xs font-semibold text-destructive">Remove access</button></div></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">{permissionLabels.map(([key, label]) => <label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(draft[key])} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />{label}</label>)}</div><button disabled={busy} onClick={() => onSave(draft, role)} className="mt-3 rounded-lg bg-secondary px-3 py-2 text-xs font-semibold text-secondary-foreground">Save permissions</button></div>;
}
