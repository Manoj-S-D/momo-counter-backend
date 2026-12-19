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

const json = (statusCode, body, event) => {
  const origins = (process.env.ALLOWED_ORIGINS || 'https://manoj-s-d.github.io').split(',').map((value) => value.trim()).filter(Boolean);
  const requestedOrigin = event?.headers?.origin || event?.headers?.Origin || '';
  const allowOrigin = origins.includes(requestedOrigin) ? requestedOrigin : origins[0];
  return { statusCode, headers: { 'content-type': 'application/json', 'access-control-allow-origin': allowOrigin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' }, body: JSON.stringify(body) };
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
  return { token, client };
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

async function listShops() {
  const shops = dataOrThrow(await elevated.from('shops').select('id,name,owner_user_id,created_at').order('created_at', { ascending: false }), 'Could not load shops.') || [];
  const subscriptions = dataOrThrow(await elevated.from('subscriptions').select('shop_id,plan,status,starts_at,ends_at,upgrade_url,service_email_consent_at,updated_at'), 'Could not load subscriptions.') || [];
  const userMap = await listUsersById();
  const subscriptionMap = new Map(subscriptions.map((subscription) => [subscription.shop_id, subscription]));
  return shops.map((shop) => ({ ...shop, owner: userMap.get(shop.owner_user_id) || null, subscription: subscriptionMap.get(shop.id) || null }));
}

async function createShopAccount(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const shopName = String(body.shopName || '').trim();
  const password = String(body.password || '');
  const endsAt = String(body.endsAt || '');
  if (!email || !name || !shopName || password.length < 8 || !/^\d{4}-\d{2}-\d{2}$/.test(endsAt) || body.serviceEmailConsent !== true) {
    throw Object.assign(new Error('Enter the customer, shop, password (at least 8 characters), subscription end date, and confirm the customer agreed to service emails.'), { statusCode: 400 });
  }
  const created = dataOrThrow(await adminAuth.createUser({ email, password, name }), 'Could not create the customer account.');
  const user = created.user;
  if (!user?.id) throw new Error('Account was created but its user ID was not returned.');
  try {
    const shop = dataOrThrow(await elevated.from('shops').insert({ name: shopName, owner_user_id: user.id }).select('id,name,owner_user_id,created_at').single(), 'Could not create the shop record.');
    dataOrThrow(await elevated.from('shop_memberships').insert({ shop_id: shop.id, user_id: user.id, role: 'owner' }), 'Could not link the customer to the shop.');
    const subscription = dataOrThrow(await elevated.from('subscriptions').insert({ shop_id: shop.id, plan: String(body.plan || 'Basic').trim() || 'Basic', status: 'active', starts_at: indiaDate(), ends_at: endsAt, upgrade_url: body.upgradeUrl || null, service_email_consent_at: new Date().toISOString() }).select('*').single(), 'Could not save the subscription.');
    return { ...shop, owner: user, subscription };
  } catch (error) {
    await adminAuth.deleteUser({ userId: user.id }).catch(() => {});
    throw error;
  }
}

async function updateShop(shopId, body) {
  const current = (await listShops()).find((row) => row.id === shopId);
  if (!current) throw Object.assign(new Error('Shop not found.'), { statusCode: 404 });
  const next = {
    plan: String(body.plan ?? current.subscription?.plan ?? 'Basic').trim(),
    status: String(body.status ?? current.subscription?.status ?? 'active'),
    starts_at: String(body.startsAt ?? current.subscription?.starts_at ?? indiaDate()),
    ends_at: String(body.endsAt ?? current.subscription?.ends_at ?? ''),
    upgrade_url: body.upgradeUrl === undefined ? current.subscription?.upgrade_url ?? null : body.upgradeUrl || null,
    service_email_consent_at: body.serviceEmailConsent === undefined
      ? current.subscription?.service_email_consent_at ?? null
      : body.serviceEmailConsent === true
        ? current.subscription?.service_email_consent_at || new Date().toISOString()
        : null,
    updated_at: new Date().toISOString(),
  };
  if (!['active', 'suspended', 'expired'].includes(next.status) || !next.ends_at || !next.plan) throw Object.assign(new Error('Check the plan, status, and subscription dates.'), { statusCode: 400 });
  const saved = dataOrThrow(await elevated.from('subscriptions').upsert({ shop_id: shopId, ...next }, { onConflict: 'shop_id' }).select('*').single(), 'Could not update the subscription.');
  const ownerId = current.owner_user_id;
  if (next.status === 'suspended') dataOrThrow(await adminAuth.banUser({ userId: ownerId, reason: 'Account suspended by platform administrator.' }), 'Subscription saved, but account suspension failed.');
  if (next.status === 'active') dataOrThrow(await adminAuth.unbanUser({ userId: ownerId }), 'Subscription saved, but account activation failed.');
  return { ...current, subscription: saved };
}

async function setUserActive(userId, active) {
  const user = active
    ? dataOrThrow(await adminAuth.unbanUser({ userId }), 'Could not activate account.')
    : dataOrThrow(await adminAuth.banUser({ userId, reason: 'Account deactivated by platform administrator.' }), 'Could not deactivate account.');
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
    const days = Math.ceil((Date.parse(`${sub.ends_at}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    const kind = days === 7 ? '7-days' : days === 1 ? '1-day' : days === 0 ? 'expires-today' : days < 0 && days >= -1 ? 'expired' : null;
    if (!kind) continue;
    const reminderKey = `${kind}:${sub.ends_at}`;
    const title = days < 0 ? 'Your POS subscription has ended' : days === 0 ? 'Your POS subscription ends today' : `Your POS subscription ends in ${days} day${days === 1 ? '' : 's'}`;
    const message = days < 0
      ? `The ${sub.plan} subscription for ${shop.name} ended on ${sub.ends_at}. Contact your POS administrator to renew access.`
      : `The ${sub.plan} subscription for ${shop.name} ends on ${sub.ends_at}. Contact your POS administrator to renew or upgrade.`;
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

export const handler = async (event) => {
  if (event.requestContext?.http?.method === 'OPTIONS') return json(204, {}, event);
  try {
    if (event.source === 'aws.events' && event['detail-type'] === 'Scheduled Event') return json(200, await sendReminderEmails(), event);
    await requireAdmin(event);
    const method = event.requestContext?.http?.method || event.httpMethod;
    const path = event.rawPath || event.path || '';
    if (method === 'GET' && path.endsWith('/admin/shops')) return json(200, { shops: await listShops() }, event);
    if (method === 'POST' && path.endsWith('/admin/shops')) return json(201, { shop: await createShopAccount(JSON.parse(event.body || '{}')) }, event);
    const shopMatch = path.match(/\/admin\/shops\/([^/]+)$/);
    if (method === 'PATCH' && shopMatch) return json(200, { shop: await updateShop(decodeURIComponent(shopMatch[1]), JSON.parse(event.body || '{}')) }, event);
    const userMatch = path.match(/\/admin\/users\/([^/]+)\/activation$/);
    if (method === 'PATCH' && userMatch) {
      const body = JSON.parse(event.body || '{}');
      return json(200, { user: await setUserActive(decodeURIComponent(userMatch[1]), body.active === true) }, event);
    }
    return json(404, { error: 'Route not found.' }, event);
  } catch (error) {
    console.error('Admin API request failed', { code: error.code, statusCode: error.statusCode || 500 });
    return json(error.statusCode || 500, { error: error.message || 'Request failed.' }, event);
  }
};
