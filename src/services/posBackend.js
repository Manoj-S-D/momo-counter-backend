import { createClient } from '@aws-amplifygen3/backend-client-js';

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

export async function loadShopData(shopId) {
  const backend = getPosBackend();
  const [menuResult, salesResult] = await Promise.all([
    backend.from('menu_items').select('id, name, category, half_price, full_price, icon').eq('shop_id', shopId).order('name'),
    backend.from('sales').select('id, bill_number, created_at, customer, payment_mode, items, total').eq('shop_id', shopId).order('created_at', { ascending: false }).limit(1000),
  ]);
  return {
    menu: unwrap(menuResult, 'Could not load menu').map(menuFromRow),
    sales: unwrap(salesResult, 'Could not load sales').map(saleFromRow),
  };
}

export async function seedMenu(shopId, menu) {
  const backend = getPosBackend();
  const rows = menu.map((item) => ({
    id: item.id,
    shop_id: shopId,
    name: item.name,
    category: item.category,
    half_price: item.halfPrice,
    full_price: item.fullPrice,
    icon: item.icon,
  }));
  unwrap(await backend.from('menu_items').insert(rows), 'Could not add starter menu');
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
