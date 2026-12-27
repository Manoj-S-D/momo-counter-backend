import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import credentialProviders from '@aws-sdk/credential-providers';

const backendUrl = process.env.AMPLIFY_BACKEND_URL;
const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
const senderEmail = process.env.SES_SENDER_EMAIL;
const ses = new SESv2Client({ region: process.env.SES_REGION || process.env.AWS_REGION });
const credentialsProvider = credentialProviders.fromNodeProviderChain();
const adminAuth = createServerAdmin({ baseUrl: `${backendUrl}/auth` });
const elevated = createClient(backendUrl, { awsCredentialsProvider: credentialsProvider });

const indiaDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return fields.year + '-' + fields.month + '-' + fields.day;
};

const addDays = (date, days) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + Number(days)); return value.toISOString().slice(0, 10); };

const subscriptionAccessAllowed = (sub, today = indiaDate()) => {
  if (!sub || sub.status !== 'active' || sub.payment_status === 'cancelled' || today < sub.starts_at) return false;
  const isTrial = sub.payment_status === 'trial';
  const endDate = isTrial ? (sub.trial_ends_at || sub.ends_at) : sub.ends_at;
  return Boolean(endDate) && Date.parse(`${today}T00:00:00Z`) <= Date.parse(`${endDate}T00:00:00Z`) + (isTrial ? 0 : Number(sub.grace_days || 0) * 86400000);
};

const json = (statusCode, body, event) => {
  const origins = (process.env.ALLOWED_ORIGINS || 'https://manoj-s-d.github.io').split(',').map((value) => value.trim()).filter(Boolean);
  const requestedOrigin = event?.headers?.origin || event?.headers?.Origin || '';
  const allowOrigin = origins.includes(requestedOrigin) ? requestedOrigin : origins[0];
  return { statusCode, headers: { 'content-type': 'application/json', 'access-control-allow-origin': allowOrigin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' }, body: JSON.stringify(body) };
};
const dataOrThrow = (result, message) => {
  if (result?.error) throw new Error(result.error.message || message);
  return result?.data;
};

async function requireAdmin(event) {
  const authorization = event.headers?.authorization || event.headers?.Authorization || '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error('Sign in to continue.'), { statusCode: 401 });
  const client = createClient(backendUrl, publishableKey, { webTokenProvider: () => token });
  const result = await client.from('platform_admins').select('user_id').limit(1);
  if (result.error) throw new Error(result.error.message || 'Could not verify admin access.');
  if (!result.data?.length) throw Object.assign(new Error('Admin access required.'), { statusCode: 403 });
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  return { token, client, userId: claims.sub };
}

async function listUsersById() {
  const users = [];
  for (let offset = 0; ; offset += 100) {
    const page = dataOrThrow(await adminAuth.listUsers({ limit: 100, offset, sortBy: 'email' }), 'Could not list accounts.');
    users.push(...(page.users || []));
    if (users.length >= page.total || !page.users?.length) break;
  }
  return new Map(users.map((user) => [user.id, user]));
}

const SHOP_PERMISSION_KEYS = new Set(['manage_menu', 'create_orders', 'manage_orders', 'view_reports', 'print_receipts', 'manage_staff', 'manage_payment_modes', 'manage_profile']);

async function requireShopPermission(event, shopId, permission) {
  const authorization = event.headers?.authorization || event.headers?.Authorization || '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error('Sign in to continue.'), { statusCode: 401 });
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  const client = createClient(backendUrl, publishableKey, { webTokenProvider: () => token });
  const membership = dataOrThrow(await client.from('shop_memberships').select('id,role,permissions').eq('shop_id', shopId).eq('user_id', claims.sub).maybeSingle(), 'Could not verify shop access.');
  if (!membership || (membership.role !== 'owner' && membership.permissions?.[permission] !== true)) {
    throw Object.assign(new Error('This shop permission is required.'), { statusCode: 403 });
  }
  const shop = dataOrThrow(await client.from('shops').select('id,name,account_status').eq('id', shopId).single(), 'Could not load shop.');
  const sub = dataOrThrow(await client.from('subscriptions').select('status,starts_at,ends_at,grace_days,payment_status').eq('shop_id', shopId).maybeSingle(), 'Could not load subscription.');
  const today = indiaDate();
  const allowed = shop.account_status === 'active' && subscriptionAccessAllowed(sub, today);
  if (!allowed) throw Object.assign(new Error('Shop POS access is disabled by account or subscription status.'), { statusCode: 403 });
  return { client, userId: claims.sub, membership, shop };
}

function cleanStaffPermissions(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('Staff permissions must be an object.'), { statusCode: 400 });
  return Object.fromEntries([...SHOP_PERMISSION_KEYS].map((key) => [key, value[key] === true]));
}

async function listShopStaff(event, shopId) {
  const { client } = await requireShopPermission(event, shopId, 'manage_staff');
  const memberships = dataOrThrow(await client.from('shop_memberships').select('id,shop_id,user_id,role,permissions,created_at').eq('shop_id', shopId).order('created_at'), 'Could not load staff.') || [];
  const users = await listUsersById();
  return memberships.map((member) => ({ ...member, user: users.get(member.user_id) || null }));
}

async function createShopStaff(event, shopId, body) {
  await requireShopPermission(event, shopId, 'manage_staff');
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const password = String(body.password || '');
  const role = String(body.role || 'cashier');
  if (!email || !name || password.length < 8 || !['admin', 'cashier'].includes(role)) throw Object.assign(new Error('Enter staff name, email, a password with at least 8 characters, and a valid role.'), { statusCode: 400 });
  const userResult = dataOrThrow(await adminAuth.createUser({ email, name, password }), 'Could not create staff login.');
  const permissions = cleanStaffPermissions(role === 'admin' ? { manage_menu: true, create_orders: true, manage_orders: true, view_reports: true, print_receipts: true, manage_staff: false, manage_payment_modes: false, manage_profile: false } : { create_orders: true, print_receipts: true });
  try {
    const member = dataOrThrow(await elevated.from('shop_memberships').insert({ shop_id: shopId, user_id: userResult.user.id, role, permissions }).select('id,shop_id,user_id,role,permissions,created_at').single(), 'Could not add staff to the shop.');
    return { ...member, user: userResult.user };
  } catch (error) {
    await adminAuth.deleteUser({ userId: userResult.user.id }).catch(() => {});
    throw error;
  }
}

async function updateShopStaff(event, shopId, membershipId, body) {
  await requireShopPermission(event, shopId, 'manage_staff');
  const current = dataOrThrow(await elevated.from('shop_memberships').select('id,user_id,role').eq('id', membershipId).eq('shop_id', shopId).maybeSingle(), 'Could not verify staff account.');
  if (!current || current.role === 'owner') throw Object.assign(new Error('That staff account cannot be changed.'), { statusCode: 404 });
  const role = String(body.role || current.role);
  if (!['admin', 'cashier'].includes(role)) throw Object.assign(new Error('Choose admin or cashier.'), { statusCode: 400 });
  const permissions = cleanStaffPermissions(body.permissions || {});
  if (permissions.manage_staff && role !== 'admin') throw Object.assign(new Error('Only shop admins may manage staff.'), { statusCode: 400 });
  return dataOrThrow(await elevated.from('shop_memberships').update({ role, permissions }).eq('id', membershipId).eq('shop_id', shopId).select('id,shop_id,user_id,role,permissions,created_at').single(), 'Could not update staff permissions.');
}

async function removeShopStaff(event, shopId, membershipId) {
  await requireShopPermission(event, shopId, 'manage_staff');
  const current = dataOrThrow(await elevated.from('shop_memberships').select('id,user_id,role').eq('id', membershipId).eq('shop_id', shopId).maybeSingle(), 'Could not verify staff account.');
  if (!current || current.role === 'owner') throw Object.assign(new Error('That staff account cannot be removed.'), { statusCode: 404 });
  dataOrThrow(await elevated.from('shop_memberships').delete().eq('id', membershipId).eq('shop_id', shopId), 'Could not remove staff access.');
  return { removed: true };
}

async function listShops() {
  const shops = dataOrThrow(await elevated.from('shops').select('id,name,owner_user_id,created_at,account_status,closed_at').order('created_at', { ascending: false }), 'Could not load shops.') || [];
  const subscriptions = dataOrThrow(await elevated.from('subscriptions').select('shop_id,plan,status,starts_at,ends_at,upgrade_url,service_email_consent_at,updated_at,fee_amount,currency,billing_interval,payment_status,grace_days,trial_ends_at'), 'Could not load subscriptions.') || [];
  const userMap = await listUsersById();
  const subscriptionMap = new Map(subscriptions.map((subscription) => [subscription.shop_id, subscription]));
  return shops.map((shop) => ({ ...shop, owner: userMap.get(shop.owner_user_id) || null, subscription: subscriptionMap.get(shop.id) || null }));
}

async function listSubscriptionPayments(shopId) {
  let query = elevated.from('subscription_payments').select('id,shop_id,amount,currency,paid_at,period_start,period_end,payment_method,reference,notes,recorded_by_user_id,created_at').order('paid_at', { ascending: false }).limit(500);
  if (shopId) query = query.eq('shop_id', shopId);
  return dataOrThrow(await query, 'Could not load subscription payments.') || [];
}

async function writeAudit(actorUserId, shopId, action, details = {}) {
  dataOrThrow(await elevated.from('platform_audit_log').insert({
    actor_user_id: actorUserId || null, shop_id: shopId || null, action,
    details: JSON.parse(JSON.stringify(details)),
  }), 'Could not save platform audit record.');
}

async function getPlatformSummary() {
  const shops = await listShops();
  const payments = await listSubscriptionPayments();
  const today = indiaDate();
  return { totals: {
    shops: shops.length,
    activeShops: shops.filter((shop) => shop.account_status === 'active' && !shop.owner?.banned).length,
    pendingApproval: shops.filter((shop) => shop.account_status === 'pending_approval').length,
    suspended: shops.filter((shop) => shop.account_status === 'suspended' || shop.subscription?.status === 'suspended').length,
    due: shops.filter((shop) => ['due', 'overdue'].includes(shop.subscription?.payment_status)).length,
    expired: shops.filter((shop) => shop.subscription && shop.subscription.ends_at < today).length,
    paymentsReceived: payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    currency: 'INR',
  } };
}

async function listPlans() {
  return dataOrThrow(await elevated.from('subscription_plans').select('*').order('fee_amount'), 'Could not load subscription plans.') || [];
}

async function savePlan(body, planId, actorUserId) {
  const name = String(body.name || '').trim();
  const feeAmount = Number(body.feeAmount);
  const billingInterval = String(body.billingInterval || 'monthly');
  const trialDays = Number(body.trialDays || 0);
  const graceDays = Number(body.graceDays || 0);
  if (!name || !Number.isFinite(feeAmount) || feeAmount < 0 || !['monthly', 'annual', 'custom'].includes(billingInterval) || !Number.isInteger(trialDays) || trialDays < 0 || trialDays > 365 || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90) {
    throw Object.assign(new Error('Enter a valid plan name, fee, interval, trial, and grace period.'), { statusCode: 400 });
  }
  const row = { name, fee_amount: feeAmount, currency: String(body.currency || 'INR').toUpperCase(), billing_interval: billingInterval, trial_days: trialDays, grace_days: graceDays, active: body.active !== false, terms: String(body.terms || '').trim(), updated_at: new Date().toISOString() };
  const saved = dataOrThrow(await elevated.from('subscription_plans').upsert(planId ? { id: planId, ...row } : row, { onConflict: planId ? 'id' : 'name' }).select('*').single(), 'Could not save plan.');
  await writeAudit(actorUserId, null, planId ? 'subscription_plan_updated' : 'subscription_plan_created', { planId: saved.id, name: saved.name, feeAmount: saved.fee_amount });
  return saved;
}

async function recordSubscriptionPayment(shopId, body, actorUserId) {
  const shop = (await listShops()).find((row) => row.id === shopId);
  if (!shop) throw Object.assign(new Error('Shop not found.'), { statusCode: 404 });
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw Object.assign(new Error('Payment amount must be greater than zero.'), { statusCode: 400 });
  const payment = dataOrThrow(await elevated.from('subscription_payments').insert({
    shop_id: shopId, amount, currency: String(body.currency || shop.subscription?.currency || 'INR').toUpperCase(),
    paid_at: body.paidAt || new Date().toISOString(), period_start: body.periodStart || null, period_end: body.periodEnd || null,
    payment_method: String(body.paymentMethod || 'manual').trim(), reference: String(body.reference || '').trim() || null,
    notes: String(body.notes || '').trim(), recorded_by_user_id: actorUserId,
  }).select('*').single(), 'Could not record payment.');
  const subUpdate = { shop_id: shopId, plan: shop.subscription?.plan || 'Basic', status: 'active', starts_at: body.periodStart || shop.subscription?.starts_at || indiaDate(), ends_at: body.periodEnd || shop.subscription?.ends_at || indiaDate(), upgrade_url: shop.subscription?.upgrade_url || null, service_email_consent_at: shop.subscription?.service_email_consent_at || null, fee_amount: shop.subscription?.fee_amount ?? amount, currency: payment.currency, billing_interval: shop.subscription?.billing_interval || 'monthly', payment_status: 'paid', grace_days: shop.subscription?.grace_days ?? 3, trial_ends_at: null, updated_at: new Date().toISOString() };
  try {
    dataOrThrow(await elevated.from('subscriptions').upsert(subUpdate, { onConflict: 'shop_id' }), 'Payment recorded, but subscription could not be renewed.');
  } catch (error) {
    await elevated.from('subscription_payments').delete().eq('id', payment.id);
    throw error;
  }
  if (shop.account_status !== 'closed') {
    dataOrThrow(await elevated.from('shops').update({ account_status: 'active' }).eq('id', shopId), 'Payment recorded, but shop could not be reactivated.');
    await adminAuth.unbanUser({ userId: shop.owner_user_id });
  }
  await writeAudit(actorUserId, shopId, 'subscription_payment_recorded', { paymentId: payment.id, amount, currency: payment.currency, periodEnd: payment.period_end });
  return payment;
}

async function sendPlatformNotification(body, actorUserId) {
  const kind = String(body.kind || 'service');
  const title = String(body.title || '').trim();
  const message = String(body.message || '').trim();
  if (!['service', 'offer'].includes(kind) || !title || !message) throw Object.assign(new Error('Enter a title, message, and valid notification type.'), { statusCode: 400 });
  const shops = await listShops();
  const requested = Array.isArray(body.shopIds) ? [...new Set(body.shopIds.map(String))] : [];
  const recipients = body.all === true ? shops.filter((shop) => shop.account_status === 'active') : shops.filter((shop) => requested.includes(shop.id) && shop.account_status === 'active');
  if (!recipients.length) throw Object.assign(new Error('Select at least one active shop.'), { statusCode: 400 });
  const broadcastId = crypto.randomUUID();
  const rows = recipients.map((shop) => ({ broadcast_id: broadcastId, shop_id: shop.id, kind, title, message, created_by_user_id: actorUserId }));
  dataOrThrow(await elevated.from('platform_notifications').insert(rows), 'Could not send notification.');
  await writeAudit(actorUserId, null, 'platform_notification_sent', { broadcastId, kind, recipientShopIds: recipients.map((shop) => shop.id) });
  return { broadcastId, recipientCount: recipients.length };
}

async function createShopAccount(body, actorUserId) {
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const shopName = String(body.shopName || '').trim();
  const password = String(body.password || '');
  const endsAt = String(body.endsAt || '');
  const accountStatus = String(body.accountStatus || 'active');
  const paymentStatus = String(body.paymentStatus || 'trial');
  const planName = String(body.plan || 'Basic').trim() || 'Basic';
  const configuredPlan = (await listPlans()).find((plan) => plan.name === planName && plan.active);
  const feeAmount = Number(body.feeAmount ?? configuredPlan?.fee_amount ?? 499);
  const startsAt = String(body.startsAt || indiaDate());
  const graceDays = Number(body.graceDays ?? configuredPlan?.grace_days ?? 3);
  const trialDays = Number(configuredPlan?.trial_days ?? 0);
  const trialEndsAt = paymentStatus === 'trial' ? String(body.trialEndsAt || (trialDays ? addDays(startsAt, trialDays) : endsAt)) : null;
  const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!email || !name || !shopName || password.length < 8 || !validDate(endsAt) || !validDate(startsAt) || endsAt < startsAt || (trialEndsAt && (!validDate(trialEndsAt) || trialEndsAt < startsAt)) || body.serviceEmailConsent !== true || !['active', 'pending_approval'].includes(accountStatus) || !['paid', 'due', 'trial'].includes(paymentStatus) || !Number.isFinite(feeAmount) || feeAmount < 0 || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90) {
    throw Object.assign(new Error('Enter valid customer and shop details, subscription, password, dates, and email consent.'), { statusCode: 400 });
  }
  const created = dataOrThrow(await adminAuth.createUser({ email, password, name }), 'Could not create the customer account.');
  const user = created.user;
  if (!user?.id) throw new Error('Account was created but its user ID was not returned.');
  try {
    const shop = dataOrThrow(await elevated.from('shops').insert({ name: shopName, owner_user_id: user.id, account_status: accountStatus }).select('id,name,owner_user_id,created_at,account_status').single(), 'Could not create the shop record.');
    dataOrThrow(await elevated.from('shop_memberships').insert({ shop_id: shop.id, user_id: user.id, role: 'owner', permissions: {} }), 'Could not link the customer to the shop.');
    const subscription = dataOrThrow(await elevated.from('subscriptions').insert({
      shop_id: shop.id, plan: planName, status: 'active',
      starts_at: startsAt, ends_at: endsAt, trial_ends_at: trialEndsAt, upgrade_url: body.upgradeUrl || null,
      service_email_consent_at: new Date().toISOString(), payment_status: paymentStatus, fee_amount: feeAmount,
      currency: String(body.currency || configuredPlan?.currency || 'INR').toUpperCase(), billing_interval: body.billingInterval || configuredPlan?.billing_interval || 'monthly',
      grace_days: graceDays,
    }).select('*').single(), 'Could not save the subscription.');
    if (accountStatus !== 'active') await adminAuth.banUser({ userId: user.id, reason: 'Shop pending platform approval.' });
    await writeAudit(actorUserId, shop.id, 'shop_created', { shopName, accountStatus, plan: subscription.plan, feeAmount, paymentStatus });
    return { ...shop, owner: user, subscription };
  } catch (error) {
    await adminAuth.deleteUser({ userId: user.id }).catch(() => {});
    throw error;
  }
}

async function updateShop(shopId, body, actorUserId) {
  const current = (await listShops()).find((row) => row.id === shopId);
  if (!current) throw Object.assign(new Error('Shop not found.'), { statusCode: 404 });
  const next = {
    plan: String(body.plan ?? current.subscription?.plan ?? 'Basic').trim(),
    status: String(body.status ?? current.subscription?.status ?? 'active'),
    starts_at: String(body.startsAt ?? current.subscription?.starts_at ?? indiaDate()),
    ends_at: String(body.endsAt ?? current.subscription?.ends_at ?? ''),
    upgrade_url: body.upgradeUrl === undefined ? current.subscription?.upgrade_url ?? null : body.upgradeUrl || null,
    service_email_consent_at: body.serviceEmailConsent === undefined ? current.subscription?.service_email_consent_at ?? null : body.serviceEmailConsent === true ? current.subscription?.service_email_consent_at || new Date().toISOString() : null,
    fee_amount: Number(body.feeAmount ?? current.subscription?.fee_amount ?? 499),
    currency: String(body.currency ?? current.subscription?.currency ?? 'INR').toUpperCase(),
    billing_interval: String(body.billingInterval ?? current.subscription?.billing_interval ?? 'monthly'),
    payment_status: String(body.paymentStatus ?? current.subscription?.payment_status ?? 'untracked'),
    grace_days: Number(body.graceDays ?? current.subscription?.grace_days ?? 3),
    trial_ends_at: body.trialEndsAt === undefined ? current.subscription?.trial_ends_at ?? null : body.trialEndsAt || null,
    updated_at: new Date().toISOString(),
  };
  const accountStatus = String(body.accountStatus ?? current.account_status ?? 'active');
  if (!['active', 'suspended', 'expired'].includes(next.status) || !['paid', 'due', 'overdue', 'trial', 'cancelled', 'untracked'].includes(next.payment_status) || !['active', 'pending_approval', 'suspended', 'closed'].includes(accountStatus) || !next.ends_at || !next.plan || !Number.isFinite(next.fee_amount) || next.fee_amount < 0 || !Number.isInteger(next.grace_days) || next.grace_days < 0 || next.grace_days > 90) {
    throw Object.assign(new Error('Check shop status, plan, payment status, fee, and subscription dates.'), { statusCode: 400 });
  }
  const saved = dataOrThrow(await elevated.from('subscriptions').upsert({ shop_id: shopId, ...next }, { onConflict: 'shop_id' }).select('*').single(), 'Could not update the subscription.');
  dataOrThrow(await elevated.from('shops').update({ account_status: accountStatus, closed_at: accountStatus === 'closed' ? new Date().toISOString() : null }).eq('id', shopId), 'Subscription saved, but shop status failed.');
  const accessAllowed = accountStatus === 'active' && subscriptionAccessAllowed(next);
  if (accessAllowed) await adminAuth.unbanUser({ userId: current.owner_user_id });
  else await adminAuth.banUser({ userId: current.owner_user_id, reason: 'Shop subscription or account status requires POS access to be disabled.' });
  await writeAudit(actorUserId, shopId, 'shop_subscription_or_access_updated', { previous: { accountStatus: current.account_status, subscriptionStatus: current.subscription?.status, paymentStatus: current.subscription?.payment_status }, next: { accountStatus, subscriptionStatus: next.status, paymentStatus: next.payment_status, endsAt: next.ends_at, graceDays: next.grace_days } });
  return { ...current, account_status: accountStatus, subscription: saved };
}

async function setUserActive(userId, active, actorUserId) {
  const shop = (await listShops()).find((row) => row.owner_user_id === userId);
  if (!shop) throw Object.assign(new Error('Shop not found for that account.'), { statusCode: 404 });
  if (active && shop.account_status === 'closed') throw Object.assign(new Error('Closed shops must be explicitly reopened from the shop subscription form.'), { statusCode: 409 });
  if (active) {
    const sub = shop.subscription;
    const today = indiaDate();
    const stillEntitled = subscriptionAccessAllowed(sub, today);
    if (!stillEntitled) throw Object.assign(new Error('Renew or update the subscription before restoring POS access.'), { statusCode: 409 });
  }
  const accountStatus = active ? 'active' : 'suspended';
  dataOrThrow(await elevated.from('shops').update({ account_status: accountStatus, closed_at: null }).eq('id', shop.id), 'Could not update shop access.');
  const user = active
    ? dataOrThrow(await adminAuth.unbanUser({ userId }), 'Could not activate account.')
    : dataOrThrow(await adminAuth.banUser({ userId, reason: 'Account deactivated by platform administrator.' }), 'Could not deactivate account.');
  await writeAudit(actorUserId, shop.id, active ? 'shop_access_restored' : 'shop_access_suspended', { userId, accountStatus });
  return user;
}

async function sendReminderEmails() {
  const shops = await listShops();
  const today = indiaDate();
  const created = [];
  for (const shop of shops) {
    const sub = shop.subscription;
    const recipient = shop.owner?.email;
    if (!sub || sub.status !== 'active') continue;
    const billingEnd = sub.payment_status === 'trial' ? sub.trial_ends_at || sub.ends_at : sub.ends_at;
    const days = Math.ceil((Date.parse(`${billingEnd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    const kind = days === 7 ? '7-days' : days === 1 ? '1-day' : days === 0 ? 'expires-today' : days < 0 && days >= -1 ? 'expired' : null;
    if (!kind) continue;
    const reminderKey = `${kind}:${billingEnd}`;
    const title = days < 0 ? 'Your POS subscription has ended' : days === 0 ? 'Your POS subscription ends today' : `Your POS subscription ends in ${days} day${days === 1 ? '' : 's'}`;
    const message = days < 0
      ? `The ${sub.plan} subscription for ${shop.name} ended on ${billingEnd}. Contact your POS administrator to renew access.`
      : `The ${sub.plan} subscription for ${shop.name} ends on ${billingEnd}. Contact your POS administrator to renew or upgrade.`;
    const inserted = await elevated.from('subscription_notifications').upsert({ shop_id: shop.id, reminder_key: reminderKey, title, message, due_at: new Date().toISOString() }, { onConflict: 'shop_id,reminder_key', ignoreDuplicates: true }).select('id,email_sent_at').maybeSingle();
    if (inserted.error) throw new Error(inserted.error.message);
    let notification = inserted.data;
    if (!notification) {
      const found = await elevated.from('subscription_notifications').select('id,email_sent_at').eq('shop_id', shop.id).eq('reminder_key', reminderKey).maybeSingle();
      if (found.error) throw new Error(found.error.message);
      notification = found.data;
    }
    if (!notification || notification.email_sent_at || !senderEmail || !recipient || !sub.service_email_consent_at) continue;
    const now = new Date();
    const staleClaimBefore = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
    const claimed = await elevated.from('subscription_notifications')
      .update({ email_claimed_at: now.toISOString() })
      .eq('id', notification.id)
      .is('email_sent_at', null)
      .or(`email_claimed_at.is.null,email_claimed_at.lt.${staleClaimBefore}`)
      .select('id')
      .maybeSingle();
    if (claimed.error) throw new Error(claimed.error.message);
    if (!claimed.data) continue;
    try {
      await ses.send(new SendEmailCommand({ FromEmailAddress: senderEmail, Destination: { ToAddresses: [recipient] }, Content: { Simple: { Subject: { Data: title, Charset: 'UTF-8' }, Body: { Text: { Data: `${message}\n\nRenew or upgrade: ${sub.upgrade_url || 'Please contact your POS administrator.'}`, Charset: 'UTF-8' } } } } }));
      dataOrThrow(await elevated.from('subscription_notifications').update({ email_sent_at: new Date().toISOString(), email_claimed_at: null }).eq('id', notification.id), 'Could not mark reminder email as sent.');
      created.push({ shopId: shop.id, reminderKey });
    } catch (error) {
      await elevated.from('subscription_notifications').update({ email_claimed_at: null }).eq('id', notification.id);
      throw error;
    }
  }
  return { sent: created.length };
}

async function listAudit() {
  return dataOrThrow(await elevated.from('platform_audit_log').select('id,actor_user_id,shop_id,action,details,created_at').order('created_at', { ascending: false }).limit(200), 'Could not load audit history.') || [];
}

export const handler = async (event) => {
  if (event.requestContext?.http?.method === 'OPTIONS') return json(204, {}, event);
  try {
    if (event.source === 'aws.events' && event['detail-type'] === 'Scheduled Event') return json(200, await sendReminderEmails(), event);
    const method = event.requestContext?.http?.method || event.httpMethod;
    const path = event.rawPath || event.path || '';
    const body = () => JSON.parse(event.body || '{}');
    const staffMatch = path.match(/^\/shop\/([^/]+)\/staff(?:\/([^/]+))?$/);
    if (staffMatch) {
      const shopId = decodeURIComponent(staffMatch[1]);
      const membershipId = staffMatch[2] ? decodeURIComponent(staffMatch[2]) : null;
      if (method === 'GET' && !membershipId) return json(200, { staff: await listShopStaff(event, shopId) }, event);
      if (method === 'POST' && !membershipId) return json(201, { staff: await createShopStaff(event, shopId, body()) }, event);
      if (method === 'PATCH' && membershipId) return json(200, { staff: await updateShopStaff(event, shopId, membershipId, body()) }, event);
      if (method === 'DELETE' && membershipId) return json(200, await removeShopStaff(event, shopId, membershipId), event);
    }
    const admin = await requireAdmin(event);
    if (method === 'GET' && path.endsWith('/admin/shops')) return json(200, { shops: await listShops() }, event);
    if (method === 'GET' && path.endsWith('/admin/summary')) return json(200, await getPlatformSummary(), event);
    if (method === 'GET' && path.endsWith('/admin/plans')) return json(200, { plans: await listPlans() }, event);
    if (method === 'POST' && path.endsWith('/admin/plans')) return json(201, { plan: await savePlan(JSON.parse(event.body || '{}'), null, admin.userId) }, event);
    if (method === 'POST' && path.endsWith('/admin/notifications')) return json(201, await sendPlatformNotification(JSON.parse(event.body || '{}'), admin.userId), event);
    if (method === 'GET' && path.endsWith('/admin/audit')) return json(200, { entries: await listAudit() }, event);
    if (method === 'POST' && path.endsWith('/admin/shops')) return json(201, { shop: await createShopAccount(JSON.parse(event.body || '{}'), admin.userId) }, event);
    const paymentListMatch = path.match(/\/admin\/shops\/([^/]+)\/payments$/);
    if (method === 'GET' && paymentListMatch) return json(200, { payments: await listSubscriptionPayments(decodeURIComponent(paymentListMatch[1])) }, event);
    if (method === 'POST' && paymentListMatch) return json(201, { payment: await recordSubscriptionPayment(decodeURIComponent(paymentListMatch[1]), JSON.parse(event.body || '{}'), admin.userId) }, event);
    const planMatch = path.match(/\/admin\/plans\/([^/]+)$/);
    if (method === 'PATCH' && planMatch) return json(200, { plan: await savePlan(JSON.parse(event.body || '{}'), decodeURIComponent(planMatch[1]), admin.userId) }, event);
    const shopMatch = path.match(/\/admin\/shops\/([^/]+)$/);
    if (method === 'PATCH' && shopMatch) return json(200, { shop: await updateShop(decodeURIComponent(shopMatch[1]), JSON.parse(event.body || '{}'), admin.userId) }, event);
    const userMatch = path.match(/\/admin\/users\/([^/]+)\/activation$/);
    if (method === 'PATCH' && userMatch) {
      const body = JSON.parse(event.body || '{}');
      return json(200, { user: await setUserActive(decodeURIComponent(userMatch[1]), body.active === true, admin.userId) }, event);
    }
    return json(404, { error: 'Route not found.' }, event);
  } catch (error) {
    console.error('Admin API request failed', { code: error.code, statusCode: error.statusCode || 500 });
    return json(error.statusCode || 500, { error: error.message || 'Request failed.' }, event);
  }
};
