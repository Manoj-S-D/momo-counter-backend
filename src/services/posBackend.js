import { createClient } from '@aws-amplifygen3/backend-client-js';
import { addSaleToDailySummary, getBusinessDateRange, emptyDailySummary, dailySummaryFromRows, getBusinessDate } from '@/utils/posMetrics';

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

export async function signUp(email, password, name) {
  const backend = getPosBackend();
  return unwrap(await backend.auth.signUp.email({ email, password, name }), 'Account creation failed');
}

export async function signOut() {
  const backend = getPosBackend();
  if (!backend) return;
  unwrap(await backend.auth.signOut(), 'Sign-out failed');
}

export async function findMyShop() {
  const backend = getPosBackend();
  const memberships = unwrap(
    await backend.from('shop_memberships').select('shop_id, role').order('created_at'),
    'Could not load your shop access',
  ) || [];
  if (!memberships.length) return null;
  const shop = unwrap(
    await backend.from('shops').select('id, name').eq('id', memberships[0].shop_id).single(),
    'Could not load shop',
  );
  return { ...shop, role: memberships[0].role };
}

export async function createShop(name, userId) {
  const backend = getPosBackend();
  let shop = unwrap(
    await backend.from('shops').select('id, name').eq('owner_user_id', userId).maybeSingle(),
    'Could not check for an existing shop',
  );
  if (!shop) {
    shop = unwrap(
      await backend.from('shops').insert({ name: name.trim(), owner_user_id: userId }).select('id, name').single(),
      'Could not create shop',
    );
  }
  const existingMembership = unwrap(
    await backend.from('shop_memberships').select('id').eq('shop_id', shop.id).eq('user_id', userId).maybeSingle(),
    'Could not check shop access',
  );
  if (!existingMembership) {
    unwrap(
      await backend.from('shop_memberships').insert({ shop_id: shop.id, user_id: userId, role: 'owner' }),
      'Shop created, but its owner access could not be added. Please retry.',
    );
  }
  return { ...shop, role: 'owner' };
}

const menuFromRow = (row) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  halfPrice: Number(row.half_price),
  fullPrice: Number(row.full_price),
  icon: row.icon,
});

const saleFromRow = (row) => ({
  id: row.id,
  billNumber: row.bill_number,
  createdAt: row.created_at,
  customer: row.customer,
  paymentMode: row.payment_mode,
  items: row.items,
  total: Number(row.total),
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

  const [menuResult, salesResult, summaryResult] = await Promise.all([
    backend.from('menu_items').select('id, name, category, half_price, full_price, icon').eq('shop_id', shopId).order('name'),
    backend.from('sales').select('id, bill_number, created_at, customer, payment_mode, items, total').eq('shop_id', shopId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(8),
    backend.from('sales_daily_summary').select('payment_mode, bill_count, total').eq('shop_id', shopId).eq('business_date', date),
  ]);
  const recentSales = (unwrap(salesResult, 'Could not load recent sales') || []).map(saleFromRow);
  const pendingToday = pendingBills
    .filter((bill) => !persistedPendingIds.has(bill.id) && getBusinessDate(bill.createdAt) === date)
    .map((bill) => ({ ...bill }));
  const sales = [...recentSales, ...pendingToday]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 8);
  let dailySummary = dailySummaryFromRows(unwrap(summaryResult, 'Could not load today\'s sales totals') || []);
  for (const bill of pendingToday) dailySummary = addSaleToDailySummary(dailySummary, bill);
  return {
    menu: unwrap(menuResult, 'Could not load menu').map(menuFromRow),
    sales,
    dailySummary: dailySummary || emptyDailySummary(),
    businessDate: date,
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
  };
  return menuFromRow(unwrap(
    await backend.from('menu_items').upsert(row, { onConflict: 'id' }).select('id, name, category, half_price, full_price, icon').single(),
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

export function isNetworkFailure(error) {
  return !navigator.onLine || error instanceof TypeError;
}
