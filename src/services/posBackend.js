import { createClient } from '@aws-amplifygen3/backend-client-js';
import { addSaleToDailySummary, getBusinessDateRange, emptyDailySummary, dailySummaryFromRows, getBusinessDate, PAYMENT_MODES } from '@/utils/posMetrics';

let client;

export function getPosBackend() {
  const url = import.meta.env.AMPLIFY_BACKEND_URL;
  const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  if (!client) client = createClient(url, key);
  return client;
}

function unwrap(result, action) {
  if (result.error) {
    const error = new Error(result.error.message || action);
    error.code = result.error.code;
    throw error;
  }
  return result.data;
}

export async function getSession() {
  const backend = getPosBackend();
  if (!backend) return null;
  const result = await backend.auth.getSession();
  return unwrap(result, 'Could not check sign-in')?.session ?? null;
}

export async function signIn(email, password) {
  const backend = getPosBackend();
  return unwrap(await backend.auth.signIn.email({ email, password }), 'Sign-in failed');
}

export async function checkPlatformAdmin() {
  const backend = getPosBackend();
  if (!backend) return false;
  const row = unwrap(
    await backend.from('platform_admins').select('user_id').limit(1),
    'Could not verify administrator access',
  ) || [];
  return row.length > 0;
}

export async function getShopSubscription(shopId) {
  if (!shopId) return null;
  const backend = getPosBackend();
  let result = await backend.from('subscriptions').select('plan,status,starts_at,ends_at,upgrade_url,payment_status,grace_days,trial_ends_at').eq('shop_id', shopId).maybeSingle();
  if (result.error) result = await backend.from('subscriptions').select('plan,status,starts_at,ends_at,upgrade_url').eq('shop_id', shopId).maybeSingle();
  return unwrap(result, 'Could not load subscription');
}

export async function getSubscriptionNotifications(shopId) {
  if (!shopId) return [];
  const backend = getPosBackend();
  const legacy = unwrap(
    await backend.from('subscription_notifications').select('id,title,message,due_at,read_at').eq('shop_id', shopId).order('due_at', { ascending: false }).limit(20),
    'Could not load subscription reminders',
  ) || [];
  const platformResult = await backend.from('platform_notifications').select('id,title,message,created_at,read_at,kind').eq('shop_id', shopId).order('created_at', { ascending: false }).limit(20);
  const platform = platformResult.error ? [] : (platformResult.data || []).map((row) => ({ ...row, due_at: row.created_at, notificationType: 'platform' }));
  return [...legacy.map((row) => ({ ...row, notificationType: 'subscription' })), ...platform]
    .sort((a, b) => new Date(b.due_at) - new Date(a.due_at)).slice(0, 20);
}

export async function markSubscriptionNotificationRead(notificationId, notificationType = 'subscription') {
  const backend = getPosBackend();
  const table = notificationType === 'platform' ? 'platform_notifications' : 'subscription_notifications';
  unwrap(
    await backend.from(table).update({ read_at: new Date().toISOString() }).eq('id', notificationId),
    'Could not mark notification as read',
  );
}

export async function adminApiRequest(path, session, options = {}) {
  const baseUrl = import.meta.env.VITE_POS_ADMIN_API_URL;
  if (!baseUrl) throw new Error('Admin service is not connected yet.');
  if (!session?.access_token) throw new Error('Please sign in again.');
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${session.access_token}`,
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Admin request failed.');
  return body;
}

export async function signOut() {
  const backend = getPosBackend();
  if (!backend) return;
  unwrap(await backend.auth.signOut(), 'Sign-out failed');
}

export async function findMyShop() {
  const backend = getPosBackend();
  let membershipResult = await backend.from('shop_memberships').select('shop_id, role, permissions').order('created_at');
  if (membershipResult.error) membershipResult = await backend.from('shop_memberships').select('shop_id, role').order('created_at');
  const memberships = unwrap(membershipResult, 'Could not load your shop access') || [];
  if (!memberships.length) return null;
  const shop = unwrap(
    await backend.from('shops').select('id, name').eq('id', memberships[0].shop_id).single(),
    'Could not load shop',
  );
  return { ...shop, role: memberships[0].role, permissions: memberships[0].permissions || {} };
}

const menuFromRow = (row) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  halfPrice: Number(row.half_price),
  fullPrice: Number(row.full_price),
  icon: row.icon,
  active: row.is_active !== false,
});

const saleFromRow = (row) => ({
  id: row.id,
  billNumber: row.bill_number,
  createdAt: row.created_at,
  customer: row.customer,
  paymentMode: row.payment_mode,
  items: row.items,
  total: Number(row.total),
  orderStatus: row.order_status || 'confirmed',
});

export async function loadShopData(shopId, pendingBills = []) {
  const backend = getPosBackend();
  const { date, start, end } = getBusinessDateRange();
  const pendingIds = pendingBills.map((bill) => bill.id).filter(Boolean);
  const persistedPendingIds = new Set();
  for (let offset = 0; offset < pendingIds.length; offset += 100) {
    const ids = pendingIds.slice(offset, offset + 100);
    const saved = unwrap(
      await backend.from('sales').select('id').eq('shop_id', shopId).in('id', ids),
      'Could not check queued tickets',
    ) || [];
    saved.forEach((row) => persistedPendingIds.add(row.id));
  }

  let menuResult = await backend.from('menu_items').select('id, name, category, half_price, full_price, icon, is_active').eq('shop_id', shopId).order('name');
  if (menuResult.error) {
    // Preserve compatibility with an environment before the availability migration is applied.
    menuResult = await backend.from('menu_items').select('id, name, category, half_price, full_price, icon').eq('shop_id', shopId).order('name');
  }
  let salesResult = await backend.from('sales').select('id, bill_number, created_at, customer, payment_mode, items, total, order_status').eq('shop_id', shopId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(8);
  if (salesResult.error) salesResult = await backend.from('sales').select('id, bill_number, created_at, customer, payment_mode, items, total').eq('shop_id', shopId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(8);
  const [summaryResult, modesResult] = await Promise.all([
    backend.from('sales_daily_summary').select('payment_mode, bill_count, total').eq('shop_id', shopId).eq('business_date', date),
    backend.from('shop_payment_modes').select('mode').eq('shop_id', shopId).eq('enabled', true).order('mode'),
  ]);
  const paymentModes = modesResult.error || !modesResult.data?.length
    ? PAYMENT_MODES
    : modesResult.data.map((row) => row.mode);
  const recentSales = (unwrap(salesResult, 'Could not load recent sales') || []).map(saleFromRow);
  const pendingToday = pendingBills
    .filter((bill) => !persistedPendingIds.has(bill.id) && getBusinessDate(bill.createdAt) === date)
    .map((bill) => ({ ...bill }));
  const sales = [...recentSales, ...pendingToday]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 8);
  let dailySummary = dailySummaryFromRows(unwrap(summaryResult, 'Could not load today\'s sales totals') || [], paymentModes);
  for (const bill of pendingToday) dailySummary = addSaleToDailySummary(dailySummary, bill, paymentModes);
  return {
    menu: unwrap(menuResult, 'Could not load menu').map(menuFromRow),
    sales,
    dailySummary: dailySummary || emptyDailySummary(paymentModes),
    businessDate: date,
    paymentModes,
  };
}

export async function seedMenu(shopId, menu) {
  const backend = getPosBackend();
  const rows = menu.map((item) => ({
    // The primary key is global, so seed IDs must be unique across different shops.
    id: `${shopId}:${item.id}`,
    shop_id: shopId,
    name: item.name,
    category: item.category,
    half_price: item.halfPrice,
    full_price: item.fullPrice,
    icon: item.icon,
  }));
  unwrap(await backend.from('menu_items').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }), 'Could not add starter menu');
  return rows.map(menuFromRow);
}

export async function saveMenuItem(shopId, item) {
  const backend = getPosBackend();
  const row = {
    id: item.id,
    shop_id: shopId,
    name: item.name,
    category: item.category,
    half_price: item.halfPrice,
    full_price: item.fullPrice,
    icon: item.icon,
    is_active: item.active !== false,
  };
  let saved = await backend.from('menu_items').upsert(row, { onConflict: 'id' }).select('id, name, category, half_price, full_price, icon, is_active').single();
  if (saved.error) {
    const legacy = { ...row };
    delete legacy.is_active;
    saved = await backend.from('menu_items').upsert(legacy, { onConflict: 'id' }).select('id, name, category, half_price, full_price, icon').single();
  }
  return menuFromRow(unwrap(
    saved,
    'Could not save menu item',
  ));
}

export async function removeMenuItem(shopId, itemId) {
  const backend = getPosBackend();
  unwrap(await backend.from('menu_items').delete().eq('shop_id', shopId).eq('id', itemId), 'Could not remove menu item');
}

export async function saveSale(shopId, userId, sale) {
  const backend = getPosBackend();
  const row = {
    id: sale.id,
    shop_id: shopId,
    bill_number: sale.billNumber,
    created_by_user_id: userId,
    created_at: sale.createdAt,
    customer: sale.customer,
    payment_mode: sale.paymentMode,
    items: sale.items,
    total: sale.total,
  };
  // The ticket ID is generated before saving; upsert makes offline retries idempotent.
  unwrap(
    await backend.from('sales').upsert(row, { onConflict: 'id', ignoreDuplicates: true }),
    'Could not save ticket',
  );
  return sale;
}

export async function savePaymentMode(shopId, mode, enabled) {
  const backend = getPosBackend();
  const normalized = String(mode || '').trim();
  if (!normalized || normalized.length > 40) throw new Error('Payment mode must be 1–40 characters.');
  const result = await backend.from('shop_payment_modes').upsert({ shop_id: shopId, mode: normalized, enabled: Boolean(enabled) }, { onConflict: 'shop_id,mode' }).select('shop_id,mode,enabled').single();
  return unwrap(result, 'Could not save payment mode');
}

export async function loadSalesHistory(shopId, filters = {}) {
  const backend = getPosBackend();
  let query = backend.from('sales').select('id,bill_number,created_at,customer,payment_mode,items,total,order_status,updated_at').eq('shop_id', shopId).order('created_at', { ascending: false }).limit(500);
  if (filters.from) query = query.gte('created_at', new Date(`${filters.from}T00:00:00+05:30`).toISOString());
  if (filters.to) query = query.lt('created_at', new Date(Date.parse(`${filters.to}T00:00:00+05:30`) + 86400000).toISOString());
  if (filters.paymentMode) query = query.eq('payment_mode', filters.paymentMode);
  if (filters.orderStatus) query = query.eq('order_status', filters.orderStatus);
  return (unwrap(await query, 'Could not load order history') || []).map(saleFromRow);
}

export async function updateSale(shopId, sale) {
  const backend = getPosBackend();
  const saved = unwrap(await backend.from('sales').update({
    bill_number: sale.billNumber,
    created_at: sale.createdAt,
    customer: sale.customer,
    payment_mode: sale.paymentMode,
    items: sale.items,
    total: sale.total,
    order_status: sale.orderStatus || 'confirmed',
  }).eq('shop_id', shopId).eq('id', sale.id).select('id,bill_number,created_at,customer,payment_mode,items,total,order_status,updated_at').single(), 'Could not update order');
  return saleFromRow(saved);
}

export function isNetworkFailure(error) {
  return !navigator.onLine || error instanceof TypeError;
}
