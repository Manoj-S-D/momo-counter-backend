import { useEffect, useRef, useState } from 'react';
import { checkPlatformAdmin, findMyShop, getPosBackend, getSession, getShopSubscription, getSubscriptionNotifications, isNetworkFailure, loadShopData, markSubscriptionNotificationRead, removeMenuItem as removeCloudMenuItem, saveMenuItem as saveCloudMenuItem, saveSale as saveCloudSale, signIn, signOut, savePaymentMode as saveCloudPaymentMode, loadSalesHistory, updateSale as updateCloudSale } from '@/services/posBackend';
import ApperIcon from '@/components/ApperIcon';
import PlatformAdminPanel from '@/components/PlatformAdminPanel';
import ShopStaffPanel from '@/components/ShopStaffPanel';
import { addSaleToDailySummary, emptyDailySummary, getBusinessDate, PAYMENT_MODES } from '@/utils/posMetrics';
import { printEscPosReceipt } from '@/services/bluetoothPrinter';

export const route = { path: '/', layout: 'public', access: 'public' };
export const nav = { label: 'Counter', icon: 'ShoppingBasket', order: 1 };

const DEFAULT_MENU = [
  { id: 'veg-steamed', name: 'Veg Steamed Momos', category: 'Veg', halfPrice: 45, fullPrice: 80, icon: 'Leaf' },
  { id: 'veg-fried', name: 'Veg Fried Momos', category: 'Veg', halfPrice: 55, fullPrice: 100, icon: 'Leaf' },
  { id: 'paneer', name: 'Paneer Momos', category: 'Veg', halfPrice: 65, fullPrice: 120, icon: 'Leaf' },
  { id: 'chicken-steamed', name: 'Chicken Steamed Momos', category: 'Chicken', halfPrice: 65, fullPrice: 120, icon: 'Drumstick' },
  { id: 'chicken-fried', name: 'Chicken Fried Momos', category: 'Chicken', halfPrice: 75, fullPrice: 140, icon: 'Drumstick' },
  { id: 'tandoori', name: 'Tandoori Momos', category: 'Special', halfPrice: 85, fullPrice: 160, icon: 'Flame' },
  { id: 'chilli', name: 'Chilli Momos', category: 'Special', halfPrice: 80, fullPrice: 150, icon: 'Flame' },
  { id: 'soup', name: 'Momo Soup', category: 'Sides', halfPrice: 30, fullPrice: 50, icon: 'Soup' },
  { id: 'cold-drink', name: 'Cold Drink', category: 'Sides', halfPrice: 20, fullPrice: 30, icon: 'CupSoda' },
];

const salesKey = 'momo-counter-sales-v1';
const outboxKey = (shopId) => `momo-counter-offline-sales-v1-${shopId}`;
const menuKey = 'momo-counter-menu-v1';
const cloudCacheKey = (userId) => `momo-counter-cloud-cache-v1-${userId}`;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

function loadLocal(key, fallback) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    return saved ?? fallback;
  } catch {
    return fallback;
  }
}

function loadCloudCache(userId) {
  return loadLocal(cloudCacheKey(userId), null);
}

function saveCloudCache(userId, data) {
  try {
    const previous = loadCloudCache(userId) || {};
    localStorage.setItem(cloudCacheKey(userId), JSON.stringify({ ...previous, ...data }));
  } catch { /* Keep the shared backend as the source of truth when local storage is unavailable. */ }
}

function getBillNumber(sales) {
  const day = getBusinessDate().replaceAll('-', '');
  const count = sales.filter((sale) => sale.billNumber?.startsWith(day)).length + 1;
  return `${day}-${String(count).padStart(3, '0')}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function daysUntilExpiry(endDate) {
  if (!endDate) return null;
  const today = getBusinessDate();
  return Math.ceil((Date.parse(endDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}

export default function Home() {
  const [sales, setSales] = useState(() => loadLocal(salesKey, []));
  const [dailySummary, setDailySummary] = useState(null);
  const [dailySummaryDate, setDailySummaryDate] = useState('');
  const [businessDate, setBusinessDate] = useState(() => getBusinessDate());
  const [menu, setMenu] = useState(() => loadLocal(menuKey, DEFAULT_MENU));
  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState('Cash');
  const [paymentModes, setPaymentModes] = useState(PAYMENT_MODES);
  const [newPaymentMode, setNewPaymentMode] = useState('');
  const [editingOrder, setEditingOrder] = useState(null);
  const [orderHistory, setOrderHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFrom, setHistoryFrom] = useState(() => getBusinessDate());
  const [historyTo, setHistoryTo] = useState(() => getBusinessDate());
  const [historyPaymentMode, setHistoryPaymentMode] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [customer, setCustomer] = useState('');
  const [notice, setNotice] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [printingBill, setPrintingBill] = useState(null);
  const printingRef = useRef(false);
  const directBluetoothPortRef = useRef(null);
  const [directBluetoothConnected, setDirectBluetoothConnected] = useState(false);
  const [directBluetoothBusy, setDirectBluetoothBusy] = useState(false);
  const [printerMethod, setPrinterMethod] = useState(() => loadLocal('momo-counter-printer-method-v1', 'USB'));
  const [paperWidth, setPaperWidth] = useState(() => loadLocal('momo-counter-printer-width-v1', 58));
  const [editingId, setEditingId] = useState(null);
  const [removingId, setRemovingId] = useState(null);
  const [draft, setDraft] = useState({ name: '', category: 'Veg', halfPrice: '', fullPrice: '', active: true });
  const cloud = getPosBackend();
  const directSerialSupported = typeof navigator !== 'undefined' && typeof navigator.serial?.requestPort === 'function';
  const [session, setSession] = useState(null);
  const [shop, setShop] = useState(null);
  const [cloudLoading, setCloudLoading] = useState(Boolean(cloud));
  const [cloudError, setCloudError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [savingSale, setSavingSale] = useState(false);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [subscription, setSubscription] = useState(null);
  const [subscriptionNotifications, setSubscriptionNotifications] = useState([]);

  useEffect(() => {
    const refreshBusinessDate = () => setBusinessDate(getBusinessDate());
    const timer = window.setInterval(refreshBusinessDate, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!cloud) return;
    let active = true;
    getSession().then((value) => {
      if (active) { setSession(value); if (value) setCloudLoading(true); }
    }).catch((error) => {
      if (active) setCloudError(error.message || 'Could not check sign-in.');
    }).finally(() => {
      if (active) setCloudLoading(false);
    });
    return () => { active = false; };
  }, [cloud]);

  useEffect(() => {
    if (!cloud || !session) return;
    let active = true;
    setCloudLoading(true);
    setCloudError('');
    (async () => {
      const adminAccess = await checkPlatformAdmin();
      if (!active) return;
      setPlatformAdmin(adminAccess);
      const memberShop = await findMyShop();
      if (!active) return;
      if (!memberShop) {
        setShop(null);
        setSubscription(null);
        setSubscriptionNotifications([]);
        setSales([]);
        setDailySummary(null);
        setDailySummaryDate('');
        setMenu([]);
        return;
      }
      let pending = [];
      try { pending = JSON.parse(localStorage.getItem(outboxKey(memberShop.id)) || '[]'); } catch { pending = []; }
      const data = await loadShopData(memberShop.id, pending);
      const [memberSubscription, reminders] = await Promise.all([
        getShopSubscription(memberShop.id),
        getSubscriptionNotifications(memberShop.id),
      ]);
      if (!active) return;
      setShop(memberShop);
      setSubscription(memberSubscription);
      setSubscriptionNotifications(reminders);
      setMenu(data.menu);
      setPaymentModes(data.paymentModes || PAYMENT_MODES);
      setMode((current) => (data.paymentModes || PAYMENT_MODES).includes(current) ? current : (data.paymentModes || PAYMENT_MODES)[0] || 'Cash');
      setSales(data.sales);
      setDailySummary(data.dailySummary);
      setDailySummaryDate(data.businessDate);
        saveCloudCache(session.user.id, { shop: memberShop, menu: data.menu, sales: data.sales, dailySummary: data.dailySummary, businessDate: data.businessDate, paymentModes: data.paymentModes || PAYMENT_MODES, subscription: memberSubscription, subscriptionNotifications: reminders });
    })().catch((error) => {
      if (!active) return;
      const cached = isNetworkFailure(error) ? loadCloudCache(session.user.id) : null;
      if (cached?.shop) {
        let pending = [];
        try { pending = JSON.parse(localStorage.getItem(outboxKey(cached.shop.id)) || '[]'); } catch { pending = []; }
        const mergedSales = new Map();
        [...(cached.sales || []), ...pending.filter((bill) => getBusinessDate(bill.createdAt) === businessDate)].forEach((bill) => mergedSales.set(bill.id, bill));
        setShop(cached.shop);
        setSubscription(cached.subscription || null);
        setSubscriptionNotifications(cached.subscriptionNotifications || []);
        setMenu(cached.menu || []);
        setPaymentModes(cached.paymentModes || PAYMENT_MODES);
        setSales([...mergedSales.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 8));
        setDailySummary(cached.businessDate === businessDate ? cached.dailySummary || emptyDailySummary() : emptyDailySummary());
        setDailySummaryDate(businessDate);
        setNotice('Offline mode: bills are saved on this device and will sync when the connection returns.');
        return;
      }
      setCloudError(error.message || 'Could not load shop data.');
    }).finally(() => {
      if (active) setCloudLoading(false);
    });
    return () => { active = false; };
  }, [cloud, session, businessDate]);

  useEffect(() => {
    if (!cloud || !session || !shop) return undefined;
    const sync = async () => {
      const key = outboxKey(shop.id);
      let queued = [];
      try { queued = JSON.parse(localStorage.getItem(key) || '[]'); } catch { queued = []; }
      if (!queued.length) return;
      const remaining = [];
      for (const bill of queued) {
        try {
          await saveCloudSale(shop.id, session.user.id, bill);
          setSales((current) => current.some((row) => row.id === bill.id) ? current : [bill, ...current]);
        } catch {
          remaining.push(bill);
        }
      }
      localStorage.setItem(key, JSON.stringify(remaining));
      if (!remaining.length && queued.length) setNotice('Offline tickets synced to the shop.');
    };
    window.addEventListener('online', sync);
    if (navigator.onLine) sync();
    return () => window.removeEventListener('online', sync);
  }, [cloud, session, shop]);

  const categories = ['All', ...new Set(menu.map((item) => item.category))];
  const visibleMenu = menu.filter((item) =>
    item.active !== false && (category === 'All' || item.category === category) &&
    item.name.toLowerCase().includes(search.toLowerCase())
  );
  const total = cart.reduce((sum, row) => sum + row.price * row.qty, 0);
  const todayKey = businessDate;
  const todaySales = sales.filter((sale) => getBusinessDate(sale.createdAt) === todayKey);
  const activeDailySummary = dailySummaryDate === businessDate ? dailySummary : null;
  const paymentTotals = paymentModes.map((payment) => ({
    payment,
    amount: activeDailySummary?.[payment]?.amount ?? todaySales.filter((sale) => sale.paymentMode === payment).reduce((sum, sale) => sum + sale.total, 0),
    count: activeDailySummary?.[payment]?.count ?? todaySales.filter((sale) => sale.paymentMode === payment).length,
  }));
  const todayBillCount = activeDailySummary
    ? paymentModes.reduce((sum, payment) => sum + (activeDailySummary[payment]?.count || 0), 0)
    : todaySales.length;
  const can = (permission) => !cloud || shop?.role === 'owner' || (shop?.role === 'admin' && !Object.keys(shop?.permissions || {}).length) || Boolean(shop?.permissions?.[permission]);
  const canCreateOrders = can('create_orders');
  const canManageOrders = can('manage_orders');
  const canManageMenu = can('manage_menu');
  const canManagePaymentModes = can('manage_payment_modes');
  const canViewReports = can('view_reports');
  const canPrint = can('print_receipts');
  const subscriptionAccessEnd = subscription?.payment_status === 'trial' ? subscription.trial_ends_at || subscription.ends_at : subscription?.ends_at;
  const subscriptionDaysRemaining = daysUntilExpiry(subscriptionAccessEnd);
  const subscriptionMissing = Boolean(cloud && shop && !subscription);
  const subscriptionExpired = Boolean(cloud && shop && (!subscription || subscription.status !== 'active' || subscription.payment_status === 'cancelled' || (subscription.payment_status === 'trial' ? subscriptionDaysRemaining < 0 : subscriptionDaysRemaining < -Number(subscription.grace_days || 0))));

  const addItem = (item, plate) => {
    if (item.active === false || subscriptionExpired) return;
    const price = plate === 'Half' ? item.halfPrice : item.fullPrice;
    const cartId = `${item.id}-${plate}`;
    setCart((current) => {
      const found = current.find((row) => row.cartId === cartId);
      return found
        ? current.map((row) => row.cartId === cartId ? { ...row, qty: row.qty + 1 } : row)
        : [...current, { cartId, id: item.id, name: item.name, plate, price, qty: 1 }];
    });
  };

  const changeQty = (cartId, delta) => {
    setCart((current) => current
      .map((row) => row.cartId === cartId ? { ...row, qty: row.qty + delta } : row)
      .filter((row) => row.qty > 0));
  };

  const savePrinterMethod = (method) => {
    setPrinterMethod(method);
    localStorage.setItem('momo-counter-printer-method-v1', JSON.stringify(method));
  };

  const savePaperWidth = (width) => {
    const nextWidth = Number(width);
    setPaperWidth(nextWidth);
    localStorage.setItem('momo-counter-printer-width-v1', JSON.stringify(nextWidth));
  };

  const saveSale = async () => {
    if (!cart.length || savingSale || subscriptionExpired || !canCreateOrders) return;
    setSavingSale(true);
    try {
      const items = cart.map(({ id, name, plate, price, qty }) => ({ menuItemId: id || undefined, name, plate, price, qty }));
      const bill = editingOrder
        ? { ...editingOrder, createdAt: editingOrder.createdAt, customer: customer.trim() || 'Walk-in customer', paymentMode: mode, items, total, orderStatus: 'confirmed' }
        : {
            id: crypto.randomUUID(),
            billNumber: cloud && shop
              ? `${getBusinessDate().replaceAll('-', '')}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
              : getBillNumber(sales),
            createdAt: new Date().toISOString(),
            customer: customer.trim() || 'Walk-in customer',
            paymentMode: mode,
            items,
            total,
            orderStatus: 'confirmed',
          };
      if (cloud && shop && session) {
        try {
          const saved = editingOrder
            ? await updateCloudSale(shop.id, bill)
            : await saveCloudSale(shop.id, session.user.id, bill);
          const nextSales = [saved, ...sales.filter((row) => row.id !== saved.id)].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)).slice(0, 8);
          let nextSummary = dailySummaryDate === businessDate ? dailySummary || emptyDailySummary(paymentModes) : emptyDailySummary(paymentModes);
          if (editingOrder && getBusinessDate(editingOrder.createdAt) === businessDate) {
            const previous = nextSummary[editingOrder.paymentMode] || { amount: 0, count: 0 };
            nextSummary = { ...nextSummary, [editingOrder.paymentMode]: { amount: Math.max(0, previous.amount - Number(editingOrder.total || 0)), count: Math.max(0, previous.count - 1) } };
          }
          if (getBusinessDate(saved.createdAt) === businessDate) nextSummary = addSaleToDailySummary(nextSummary, saved, paymentModes);
          setSales(nextSales);
          setDailySummary(nextSummary);
          setDailySummaryDate(businessDate);
          saveCloudCache(session.user.id, { shop, menu, sales: nextSales, dailySummary: nextSummary, businessDate, paymentModes });
          setNotice(editingOrder ? `Bill ${saved.billNumber} updated.` : `Bill ${saved.billNumber} saved to ${shop.name}.`);
        } catch (error) {
          if (!isNetworkFailure(error) || editingOrder) {
            setNotice(`Ticket ${editingOrder ? 'not updated' : 'not saved'}: ${error.message || 'Please try again.'}`);
            return;
          }
          const key = outboxKey(shop.id);
          let queued = [];
          try { queued = JSON.parse(localStorage.getItem(key) || '[]'); } catch { queued = []; }
          localStorage.setItem(key, JSON.stringify([...queued.filter((row) => row.id !== bill.id), bill]));
          const nextSales = [bill, ...sales.filter((row) => row.id !== bill.id)].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)).slice(0, 8);
          const nextSummary = addSaleToDailySummary(dailySummaryDate === businessDate ? dailySummary || emptyDailySummary(paymentModes) : emptyDailySummary(paymentModes), bill, paymentModes);
          setSales(nextSales);
          setDailySummary(nextSummary);
          setDailySummaryDate(businessDate);
          saveCloudCache(session.user.id, { shop, menu, sales: nextSales, dailySummary: nextSummary, businessDate, paymentModes });
          setNotice(`Bill ${bill.billNumber} saved offline. It will sync when the connection returns.`);
        }
      } else {
        const next = editingOrder ? sales.map((row) => row.id === editingOrder.id ? bill : row) : [bill, ...sales];
        localStorage.setItem(salesKey, JSON.stringify(next));
        setSales(next);
        setNotice(editingOrder ? `Bill ${bill.billNumber} updated on this device.` : `Bill ${bill.billNumber} saved on this device.`);
      }
      setCart([]);
      setCustomer('');
      setEditingOrder(null);
      window.setTimeout(() => setNotice(''), 3500);
    } catch (error) {
      setNotice(`Bill not saved: ${error.message || 'Please try again.'}`);
    } finally {
      setSavingSale(false);
    }
  };

  const changePaymentMode = async (modeName, enabled) => {
    if (!canManagePaymentModes || !shop) return;
    try {
      await saveCloudPaymentMode(shop.id, modeName, enabled);
      const next = enabled ? [...new Set([...paymentModes, modeName])] : paymentModes.filter((value) => value !== modeName);
      setPaymentModes(next);
      if (!enabled && mode === modeName) setMode(next[0] || 'Cash');
      if (session) saveCloudCache(session.user.id, { shop, paymentModes: next });
      setNotice(`${modeName} ${enabled ? 'enabled' : 'disabled'} for this shop.`);
    } catch (error) { setNotice(`Payment mode not changed: ${error.message || 'Please try again.'}`); }
  };

  const addPaymentMode = async (event) => {
    event.preventDefault();
    const value = newPaymentMode.trim();
    if (!value || value.length > 40) { setNotice('Payment mode must be 1 to 40 characters.'); return; }
    if (paymentModes.some((modeName) => modeName.toLowerCase() === value.toLowerCase())) { setNotice('That payment mode already exists.'); return; }
    await changePaymentMode(value, true);
    setNewPaymentMode('');
  };

  const saveMenuItem = async (event) => {
    event.preventDefault();
    if (!canManageMenu) return;
    const item = {
      id: editingId || crypto.randomUUID(),
      name: draft.name.trim(),
      category: draft.category,
      halfPrice: Number(draft.halfPrice),
      fullPrice: Number(draft.fullPrice),
      icon: draft.category === 'Chicken' ? 'Drumstick' : draft.category === 'Special' ? 'Flame' : draft.category === 'Sides' ? 'Soup' : 'Leaf',
      active: editingId ? menu.find((entry) => entry.id === editingId)?.active !== false : true,
    };
    try {
      const savedItem = cloud && shop ? await saveCloudMenuItem(shop.id, item) : item;
      const next = editingId ? menu.map((entry) => entry.id === editingId ? savedItem : entry) : [...menu, savedItem];
      setMenu(next);
      if (cloud && shop && session) saveCloudCache(session.user.id, { shop, menu: next });
      if (!cloud) localStorage.setItem(menuKey, JSON.stringify(next));
      setDraft({ name: '', category: 'Veg', halfPrice: '', fullPrice: '' });
      setEditingId(null);
      setNotice(`${item.name} saved to ${cloud && shop ? shop.name : 'this device'}'s menu.`);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) {
      setNotice(`Menu not saved: ${error.message || 'Please try again.'}`);
    }
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setDraft({ name: item.name, category: item.category, halfPrice: item.halfPrice, fullPrice: item.fullPrice });
  };

  const removeMenuItem = async (item) => {
    if (!canManageMenu) return;
    try {
      if (cloud && shop) await removeCloudMenuItem(shop.id, item.id);
      const next = menu.filter((entry) => entry.id !== item.id);
      setMenu(next);
      if (cloud && shop && session) saveCloudCache(session.user.id, { shop, menu: next });
      if (!cloud) localStorage.setItem(menuKey, JSON.stringify(next));
      setRemovingId(null);
      setNotice(`${item.name} removed from the menu.`);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) {
      setNotice(`Menu item not removed: ${error.message || 'Please try again.'}`);
    }
  };

  const connectDirectBluetoothPrinter = async () => {
    if (!directSerialSupported) {
      setNotice('This browser does not expose Bluetooth serial access. Open the POS in current Chrome on Android, not inside another app, then tap Bluetooth again.');
      return;
    }
    setDirectBluetoothBusy(true);
    setNotice('');
    try {
      const port = await navigator.serial.requestPort();
      if (!port.readable || !port.writable) await port.open({ baudRate: 9600 });
      const previous = directBluetoothPortRef.current;
      if (previous && previous !== port) await previous.close().catch(() => {});
      directBluetoothPortRef.current = port;
      setDirectBluetoothConnected(true);
      setNotice('Bluetooth serial printer connected. Bills will send directly while this page stays open.');
    } catch (error) {
      if (error?.name !== 'NotFoundError') setNotice('Could not connect to the printer: ' + (error.message || 'Check pairing and try again.'));
    } finally {
      setDirectBluetoothBusy(false);
    }
  };

  const disconnectDirectBluetoothPrinter = async () => {
    const port = directBluetoothPortRef.current;
    directBluetoothPortRef.current = null;
    setDirectBluetoothConnected(false);
    try { if (port?.readable || port?.writable) await port.close(); } catch { /* The printer may already be disconnected. */ }
  };

  const printBill = async (sale) => {
    if (!canPrint || printingRef.current) return;
    printingRef.current = true;
    setPrintingBill(sale.billNumber);
    const releasePrintLock = () => {
      if (!printingRef.current) return;
      printingRef.current = false;
      setPrintingBill(null);
    };
    const directPort = directBluetoothPortRef.current;
    if (directPort) {
      try {
        await printEscPosReceipt(directPort, sale, cloud && shop?.name ? shop.name : 'Momo Counter', paperWidth);
        setNotice('Bill ' + sale.billNumber + ' sent to the connected Bluetooth printer.');
      } catch (error) {
        directBluetoothPortRef.current = null;
        setDirectBluetoothConnected(false);
        setNotice('Direct printing failed: ' + (error.message || 'Reconnect the printer and try again.'));
      } finally {
        releasePrintLock();
      }
      return;
    }
    const receipt = window.open('', '_blank', 'width=420,height=640');
    if (!receipt) {
      releasePrintLock();
      setNotice('Printing was blocked. Allow pop-ups for this POS, then tap Print bill again.');
      window.setTimeout(() => setNotice(''), 5000);
      return;
    }

    const width = [58, 80].includes(Number(paperWidth)) ? Number(paperWidth) : 58;
    const rows = sale.items.map((item) =>
      `<tr><td>${escapeHtml(item.name)} — ${escapeHtml(item.plate)} × ${escapeHtml(item.qty)}</td><td class="amount">₹${escapeHtml(item.price * item.qty)}</td></tr>`
    ).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bill ${escapeHtml(sale.billNumber)}</title><style>
      @page{size:${width}mm 200mm;margin:0}
      *{box-sizing:border-box}
      html,body{margin:0;padding:0;width:${width}mm}
      body{font:12px/1.35 Arial,sans-serif;color:#222;padding:3mm}
      h1{text-align:center;font-size:18px;margin:0 0 2px}
      .muted,.foot{text-align:center;color:#555;font-size:11px}
      hr{border:0;border-top:1px dashed #888;margin:10px 0}
      .meta{line-height:1.5}
      table{width:100%;border-collapse:collapse;table-layout:fixed}
      td{padding:4px 0;vertical-align:top;overflow-wrap:anywhere}
      td.amount{text-align:right;white-space:nowrap;width:22mm}
      tr,.total{break-inside:avoid;page-break-inside:avoid}
      .total{font-size:15px;font-weight:bold}
      .foot{margin:12px 0 0}
      @media print{html,body{height:auto;min-height:0}}
    </style></head><body><h1>${escapeHtml(cloud && shop?.name ? shop.name : 'Momo Counter')}</h1><p class="muted">Customer Bill</p><hr><p class="meta">Bill: ${escapeHtml(sale.billNumber)}<br>Date: ${escapeHtml(new Date(sale.createdAt).toLocaleString('en-IN'))}<br>Customer: ${escapeHtml(sale.customer)}<br>Paid via: ${escapeHtml(sale.paymentMode)}</p><hr><table>${rows}<tr><td class="total">Total</td><td class="amount total">₹${escapeHtml(sale.total)}</td></tr></table><hr><p class="foot">Thank you! Visit again.</p></body></html>`;
    receipt.onafterprint = () => { releasePrintLock(); receipt.close(); };
    receipt.onbeforeunload = releasePrintLock;
    receipt.document.open();
    receipt.document.write(html);
    receipt.document.close();
    receipt.focus();
    try {
      receipt.print();
    } catch (error) {
      releasePrintLock();
      receipt.close();
      setNotice(`Could not open the print dialog: ${error.message || 'Please try again.'}`);
    }
  };

  const testPrint = () => printBill({
    billNumber: 'PRINTER-TEST',
    createdAt: new Date().toISOString(),
    customer: 'Printer setup test',
    paymentMode: printerMethod,
    items: [{ name: 'Test momo', plate: 'Full', qty: 1, price: 1 }],
    total: 1,
  });

  const toggleMenuItem = async (item) => {
    if (!canManageMenu) return;
    try {
      const saved = await saveCloudMenuItem(shop.id, { ...item, active: item.active === false });
      const next = menu.map((row) => row.id === item.id ? saved : row);
      setMenu(next);
      if (session) saveCloudCache(session.user.id, { shop, menu: next });
      setNotice(`${item.name} ${saved.active ? 'enabled' : 'turned off'} for new orders.`);
    } catch (error) { setNotice(`Availability not changed: ${error.message || 'Please try again.'}`); }
  };

  const openOrderHistory = async () => {
    if (!canViewReports && !canManageOrders) return;
    setHistoryLoading(true);
    try { setOrderHistory(await loadSalesHistory(shop.id, { from: historyFrom, to: historyTo, paymentMode: historyPaymentMode })); setHistoryOpen(true); }
    catch (error) { setNotice(`Order history not loaded: ${error.message || 'Please try again.'}`); }
    finally { setHistoryLoading(false); }
  };

  const editOrder = (sale) => {
    if (!canManageOrders || sale.orderStatus === 'cancelled') return;
    setEditingOrder(sale);
    setCustomer(sale.customer || '');
    setMode(sale.paymentMode);
    setCart((sale.items || []).map((item, index) => ({ cartId: `${item.menuItemId || item.name}-${item.plate || ''}-${index}`, id: item.menuItemId, name: item.name, plate: item.plate || 'Full', price: Number(item.price) || 0, qty: Number(item.qty) || 1 })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const latest = todaySales[0];

  const submitAuth = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setCloudError('');
    try {
      await signIn(email.trim(), password);
      const activeSession = await getSession();
      if (!activeSession) {
        setCloudError('Sign-in did not finish. Please try again.');
      } else {
        setCloudLoading(true);
        setSession(activeSession);
      }
    } catch (error) {
      setCloudError(error.message || 'Sign-in failed. Check the details and try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  if (cloud && cloudLoading) return <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Connecting to your shop…</div>;

  if (cloud && !session) return (
    <section className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm">
      <h1 className="text-2xl font-bold">Sign in to Momo Counter</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your administrator will provide your account access.</p>
      {cloudError && <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{cloudError}</p>}
      <form onSubmit={submitAuth} className="mt-5 space-y-3">
        <label className="block text-sm font-medium">Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
        <label className="block text-sm font-medium">Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3" /></label>
        <button disabled={authBusy} className="h-11 w-full rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60">{authBusy ? 'Please wait…' : 'Sign in'}</button>
      </form>
      <p className="mt-4 text-xs text-muted-foreground">Need access? Contact the POS administrator.</p>
    </section>
  );

  if (cloud && session && !shop && cloudError) return (
    <section className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm">
      <h1 className="text-xl font-bold">Could not open your shop</h1>
      <p role="alert" className="mt-3 text-sm text-destructive">{cloudError}</p>
      <button onClick={() => window.location.reload()} className="mt-4 h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Try again</button>
      <button onClick={async () => { await signOut(); setSession(null); setShop(null); setPlatformAdmin(false); setAdminOpen(false); setSubscription(null); setSubscriptionNotifications([]); setDailySummary(null); setDailySummaryDate(''); }} className="ml-3 text-sm underline underline-offset-4">Sign out</button>
    </section>
  );

  if (cloud && session && !shop && !platformAdmin) return (
    <section className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm">
      <h1 className="text-xl font-bold">Your shop is not set up yet</h1>
      <p className="mt-2 text-sm text-muted-foreground">Only the POS administrator can create customer accounts and shops. Contact them to activate your access.</p>
      <button onClick={async () => { await signOut(); setSession(null); setShop(null); setPlatformAdmin(false); setAdminOpen(false); setSubscription(null); setSubscriptionNotifications([]); }} className="mt-4 text-sm underline underline-offset-4">Sign out</button>
    </section>
  );

  if (cloud && session && !shop && platformAdmin) return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Platform administrator</p><h1 className="text-2xl font-bold">POS owner controls</h1></div><button onClick={async () => { await signOut(); setSession(null); setPlatformAdmin(false); setAdminOpen(false); setSubscription(null); setSubscriptionNotifications([]); }} className="text-sm underline underline-offset-4">Sign out</button></header>
      <PlatformAdminPanel session={session} onClose={() => setAdminOpen(false)} />
    </div>
  );

  if (cloud && !shop) return <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading shop…</div>;

  return (
    <div className="space-y-6">
      <section className="flex min-w-0 flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Good food, clear books.</p>
          <h1 className="mt-1 break-words text-2xl font-bold tracking-tight sm:text-3xl">Counter{cloud && shop ? ` · ${shop.name}` : ''}</h1>
          <p className="mt-2 text-sm text-muted-foreground">Choose a half or full plate, then select how the customer paid.</p>{!cloud && <p className="mt-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900">Device-only mode: tickets and menu are saved on this device until the shared shop backend is enabled.</p>}{cloud && <p className="mt-1 break-all text-xs text-emerald-700">Shared shop data · signed in as {session?.user?.email}</p>}{cloud && session && <button onClick={async () => { await signOut(); setSession(null); setShop(null); setPlatformAdmin(false); setAdminOpen(false); setSubscription(null); setSubscriptionNotifications([]); setDailySummary(null); setDailySummaryDate(''); }} className="mt-2 text-xs underline underline-offset-4">Sign out</button>}
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap lg:shrink-0">
          {platformAdmin && <button onClick={() => setAdminOpen((open) => !open)} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-primary hover:bg-primary/10 sm:px-4"><ApperIcon name="ShieldCheck" size={17} />{adminOpen ? 'Close admin' : 'Admin'}</button>}
          <button onClick={() => setPrinterOpen((open) => !open)} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4">
            <ApperIcon name="Printer" size={17} />
            {printerOpen ? 'Close printer setup' : 'Printer setup'}
          </button>
          {canManageMenu && <button onClick={() => setMenuOpen((open) => !open)} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4">
            <ApperIcon name="Settings2" size={17} />
            {menuOpen ? 'Close menu setup' : 'Manage menu'}
          </button>}
        </div>
      </section>

      {notice && (
        <div role="status" className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      {adminOpen && platformAdmin && <PlatformAdminPanel session={session} onClose={() => setAdminOpen(false)} />}
      {cloud && shop && can('manage_staff') && <ShopStaffPanel session={session} shop={shop} canManageStaff={can('manage_staff')} />}

      {subscriptionMissing && (
        <section className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <ApperIcon name="CircleAlert" size={19} className="mt-0.5 shrink-0 text-warning" />
          <div><h2 className="font-semibold">Subscription not configured</h2><p className="mt-1 text-sm text-muted-foreground">Your shop account is connected, but the POS administrator has not set a plan and renewal date yet. Billing actions are paused until it is configured.</p></div>
        </section>
      )}

      {cloud && subscription && (
        <section className={'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ' + (subscriptionExpired || subscriptionDaysRemaining <= 7 ? 'border-warning/40 bg-warning/10' : 'border-border bg-card')}>
          <div className="flex items-start gap-3"><ApperIcon name={subscriptionExpired ? 'CircleAlert' : 'CalendarClock'} size={19} className={'mt-0.5 ' + (subscriptionExpired || subscriptionDaysRemaining <= 7 ? 'text-warning' : 'text-muted-foreground')} /><div><p className="font-semibold">{subscriptionExpired ? 'Subscription expired' : (subscription.payment_status === 'trial' ? 'Trial: ' : 'Plan: ') + subscription.plan + ' · ' + (subscriptionDaysRemaining === 0 ? 'Ends today' : subscriptionDaysRemaining + ' day' + (subscriptionDaysRemaining === 1 ? '' : 's') + ' remaining')}</p><p className="mt-0.5 text-sm text-muted-foreground">{subscriptionExpired ? 'Ended ' + subscription.ends_at + '. Contact the POS administrator to renew access.' : (subscription.payment_status === 'trial' ? 'Trial ends: ' + (subscription.trial_ends_at || subscription.ends_at) : 'Renewal date: ' + subscription.ends_at)}</p></div></div>
          {subscription.upgrade_url ? <a href={subscription.upgrade_url} target="_blank" rel="noreferrer" className="flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"><ApperIcon name="ArrowUpRight" size={16} />Upgrade plan</a> : <span className="text-xs text-muted-foreground">For renewal or upgrade, contact your POS administrator.</span>}
        </section>
      )}

      {cloud && subscriptionNotifications.length > 0 && (
        <section className="space-y-2 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><ApperIcon name="Bell" size={17} />Subscription reminders</h2><span className="text-xs text-muted-foreground">{subscriptionNotifications.filter((row) => !row.read_at).length} unread</span></div>
          {subscriptionNotifications.slice(0, 3).map((item) => <div key={item.id} className="flex items-start justify-between gap-3 rounded-lg bg-muted/50 p-3"><div><p className="text-sm font-medium">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">{item.message}</p></div>{!item.read_at && <button onClick={async () => { try { await markSubscriptionNotificationRead(item.id, item.notificationType); setSubscriptionNotifications((rows) => rows.map((row) => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row)); } catch (error) { setNotice(error.message || 'Could not mark reminder read.'); } }} className="shrink-0 text-xs font-semibold underline underline-offset-4">Mark read</button>}</div>)}
        </section>
      )}

      {printerOpen && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><ApperIcon name="Printer" size={19} /></div>
            <div>
              <h2 className="text-xl font-bold">Printer setup</h2>
              <p className="text-sm text-muted-foreground">Use the system print screen, or connect a compatible Bluetooth serial printer for direct receipt output.</p>
            </div>
          </div>
          {canPrint && <>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { name: 'USB', icon: 'Cable', detail: 'Connect through a USB OTG adapter. Android may need a compatible printer app or print service.' },
              { name: 'Bluetooth', icon: 'Bluetooth', detail: 'Pair the printer with Android, then use direct serial printing below when Chrome supports it.' },
              { name: 'Wi-Fi / Ethernet', icon: 'Wifi', detail: 'Connect the printer and phone to the same network, then add it through Android’s print service.' },
            ].map((option) => (
              <button key={option.name} onClick={() => { savePrinterMethod(option.name); if (option.name === 'Bluetooth') connectDirectBluetoothPrinter(); }} className={`rounded-xl border-2 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${printerMethod === option.name ? 'border-highlight bg-highlight/10' : 'border-border hover:bg-accent'}`}>
                <span className="flex items-center gap-2 font-semibold"><ApperIcon name={option.icon} size={17} />{option.name}{printerMethod === option.name && <span className="ml-auto text-xs text-highlight">Preferred</span>}</span>
                <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">{option.detail}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="text-xs font-semibold text-muted-foreground">Receipt paper width
              <select value={paperWidth} onChange={(event) => savePaperWidth(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground sm:max-w-xs">
                <option value={58}>58 mm thermal roll</option>
                <option value={80}>80 mm thermal roll</option>
              </select>
            </label>
            <button onClick={testPrint} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"><ApperIcon name="PrinterCheck" size={16} />Print test receipt</button>
          </div>
          {directSerialSupported ? (
            <div className="mt-4 rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Android Chrome direct Bluetooth</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Pair the KP307 in Android Bluetooth settings, then choose its Bluetooth serial port in Chrome. After connecting, bill printing sends an ESC/POS receipt without opening the browser print screen.</p>
                  <p role="status" className="mt-2 text-xs font-medium">{directBluetoothConnected ? 'Bluetooth printer connected for this page.' : 'Printer not connected.'}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={directBluetoothBusy} onClick={connectDirectBluetoothPrinter} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{directBluetoothBusy ? 'Connecting…' : directBluetoothConnected ? 'Change printer' : 'Connect Bluetooth printer'}</button>
                  {directBluetoothConnected && <button type="button" onClick={disconnectDirectBluetoothPrinter} className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold">Disconnect</button>}
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-4 rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">Direct Bluetooth is unavailable in this browser. Open the POS in current Chrome on Android rather than an in-app browser, then tap Bluetooth again. The system print option remains available.</p>
          )}
          </>}
          <div className="mt-4 rounded-lg bg-muted/60 p-4 text-sm leading-relaxed">
            <p className="font-semibold">How printing works</p>
            <p className="mt-1 text-muted-foreground">Connect or pair the printer in Android, and install its print service if needed. If a Bluetooth serial printer is connected above, the test receipt and bills send directly using ESC/POS. Otherwise, the test receipt opens the Android print screen. USB OTG, Wi-Fi, and printers without serial Bluetooth continue through the Android print service.</p>
          </div>
        </section>
      )}

      {menuOpen && canManageMenu && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><ApperIcon name="Utensils" size={19} /></div>
            <div>
              <h2 className="text-xl font-bold">Menu setup</h2>
              <p className="text-sm text-muted-foreground">Add dishes, update prices, or remove items. {cloud && shop ? `Changes are shared with ${shop.name}.` : 'Changes are saved on this device.'}</p>
            </div>
          </div>
          <form onSubmit={saveMenuItem} className="grid gap-3 rounded-xl bg-muted/50 p-4 md:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end">
            <label className="text-xs font-semibold text-muted-foreground">Item name
              <input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Mushroom Momos" className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Category
              <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground">
                <option>Veg</option><option>Chicken</option><option>Special</option><option>Sides</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Half plate ₹
              <input required min="0" type="number" value={draft.halfPrice} onChange={(event) => setDraft({ ...draft, halfPrice: event.target.value })} placeholder="50" className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Full plate ₹
              <input required min="0" type="number" value={draft.fullPrice} onChange={(event) => setDraft({ ...draft, fullPrice: event.target.value })} placeholder="90" className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
            </label>
            <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">{editingId ? 'Save changes' : 'Add item'}</button>
          </form>
          {editingId && <button onClick={() => { setEditingId(null); setDraft({ name: '', category: 'Veg', halfPrice: '', fullPrice: '' }); }} className="mt-3 text-sm font-medium underline underline-offset-4">Cancel edit</button>}
          {canManagePaymentModes && <div className="mt-4 space-y-3 rounded-xl bg-muted/40 p-3"><div><h3 className="text-sm font-semibold">Payment modes</h3><p className="text-xs text-muted-foreground">Enable or turn off payment choices for this shop.</p></div><form onSubmit={addPaymentMode} className="flex flex-wrap gap-2"><input maxLength="40" value={newPaymentMode} onChange={(event) => setNewPaymentMode(event.target.value)} placeholder="Add a payment mode" className="h-10 min-w-48 flex-1 rounded-lg border border-input bg-background px-3 text-sm" /><button className="rounded-lg bg-secondary px-3 text-sm font-semibold">Add mode</button></form><div className="flex flex-wrap gap-2">{paymentModes.map((payment) => <span key={payment} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">{payment}<button type="button" aria-label={`Disable ${payment}`} onClick={() => changePaymentMode(payment, false)} disabled={paymentModes.length < 2} className="font-bold text-destructive disabled:opacity-30">×</button></span>)}</div></div>}
          <div className="mt-4 divide-y divide-border">
            {menu.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div><p className="font-semibold">{item.name}</p><p className="text-xs text-muted-foreground">{item.category} · Half {currency.format(item.halfPrice)} · Full {currency.format(item.fullPrice)}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  {removingId === item.id ? <>
                    <span className="text-xs text-muted-foreground">Remove this item?</span>
                    <button onClick={() => removeMenuItem(item)} className="rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground">Confirm remove</button>
                    <button onClick={() => setRemovingId(null)} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent">Cancel</button>
                  </> : <>
                    {!item.active && <span className="rounded-md bg-muted px-2 py-2 text-xs font-semibold text-muted-foreground">Unavailable</span>}
                    <button onClick={() => toggleMenuItem(item)} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent">{item.active === false ? 'Enable' : 'Turn off'}</button>
                    <button onClick={() => startEdit(item)} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent">Edit</button>
                    <button onClick={() => setRemovingId(item.id)} className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive hover:bg-destructive/10">Remove</button>
                  </>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search menu</span>
              <ApperIcon name="Search" size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a momo or drink…" className="h-11 w-full rounded-lg border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
            <div className="flex min-w-0 gap-2 overflow-x-auto pb-1 lg:max-w-full">
              {categories.map((item) => (
                <button key={item} onClick={() => setCategory(item)} className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${category === item ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent'}`}>
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMenu.map((item) => (
              <article key={item.id} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-3 p-4 pb-3">
                  <div>
                    <span className="mb-2 inline-flex rounded-md bg-secondary px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-secondary-foreground">{item.category}</span>
                    <p className="font-semibold leading-snug">{item.name}</p>
                  </div>
                  <ApperIcon name={item.icon} size={19} className="shrink-0 text-primary" />
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
                  <button onClick={() => addItem(item, 'Half')} className="min-h-14 rounded-lg border-2 border-highlight/50 bg-highlight/10 px-3 py-2 text-left transition-colors hover:bg-highlight/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="block text-[10px] font-bold uppercase tracking-widest text-highlight">½ Half plate</span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums">{currency.format(item.halfPrice)}</span>
                  </button>
                  <button onClick={() => addItem(item, 'Full')} className="min-h-14 rounded-lg border-2 border-primary/40 bg-primary/5 px-3 py-2 text-left transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="block text-[10px] font-bold uppercase tracking-widest text-primary">● Full plate</span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums">{currency.format(item.fullPrice)}</span>
                  </button>
                </div>
              </article>
            ))}
            {!visibleMenu.length && <p className="col-span-full rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{menu.length ? 'No menu items match. Try another search or category.' : canManageMenu ? 'Your shop menu is empty. Open Manage menu to add your first item.' : 'Your shop owner has not added menu items yet.'}</p>}
          </div>
        </div>

        <aside className="rounded-2xl border border-border bg-card p-4 shadow-sm xl:sticky xl:top-24 xl:h-fit">
          <div className="flex items-center justify-between">
            <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Current order</p><h2 className="mt-1 text-xl font-bold">New bill</h2></div>
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">{cart.reduce((sum, row) => sum + row.qty, 0)} plates</span>
          </div>
          <label className="mt-4 block text-xs font-medium text-muted-foreground">Customer (optional)
            <input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Walk-in customer" className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <div className="my-4 max-h-64 space-y-3 overflow-y-auto border-y border-border py-4">
            {!cart.length && <p className="py-5 text-center text-sm text-muted-foreground">Tap Half or Full on a menu item to start.</p>}
            {cart.map((row) => (
              <div key={row.cartId} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{row.name}</p>
                  <span className={`mt-1 inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${row.plate === 'Half' ? 'bg-highlight/15 text-highlight' : 'bg-primary/10 text-primary'}`}>{row.plate} plate · {currency.format(row.price)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button aria-label={`Remove one ${row.name} ${row.plate} plate`} onClick={() => changeQty(row.cartId, -1)} className="grid h-9 w-9 place-items-center rounded-md border border-border hover:bg-accent"><ApperIcon name="Minus" size={14} /></button>
                  <span className="w-5 text-center text-sm tabular-nums">{row.qty}</span>
                  <button aria-label={`Add one ${row.name} ${row.plate} plate`} onClick={() => changeQty(row.cartId, 1)} className="grid h-9 w-9 place-items-center rounded-md border border-border hover:bg-accent"><ApperIcon name="Plus" size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payment mode</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {paymentModes.map((item) => <button key={item} onClick={() => setMode(item)} className={`rounded-lg border px-2 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === item ? 'border-highlight bg-highlight text-highlight-foreground' : 'border-border hover:bg-accent'}`}>{item}</button>)}
            </div>
          </div>
          <div className="mt-5 flex items-end justify-between"><span className="text-sm text-muted-foreground">Bill total</span><span className="metric-value text-4xl font-bold tabular-nums">{currency.format(total)}</span></div>
          <button onClick={saveSale} disabled={!cart.length || savingSale || subscriptionExpired || !canCreateOrders} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ApperIcon name="ReceiptText" size={18} />{subscriptionExpired ? 'Renew to create bills' : !canCreateOrders ? 'Orders not permitted' : savingSale ? 'Saving bill…' : editingOrder ? 'Save bill changes' : cloud && shop ? 'Save bill to shop' : 'Save bill on device'}</button>
        </aside>
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between"><div><p className="text-sm text-muted-foreground">Today at a glance · India time</p><h2 className="text-xl font-bold">Sales by payment mode</h2></div><span className="text-sm text-muted-foreground">{todayBillCount} bills</span></div>
        <div className="grid gap-3 md:grid-cols-3">
          {paymentTotals.map(({ payment, amount, count }) => <div key={payment} className="flex items-end justify-between rounded-xl border border-border bg-card px-4 py-4"><div><p className="text-sm font-medium">{payment}</p><p className="mt-1 text-xs text-muted-foreground">{count} bills</p></div><p className="metric-value text-2xl font-bold tabular-nums">{currency.format(amount)}</p></div>)}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4"><div><p className="text-xs uppercase tracking-wider text-muted-foreground">{cloud && shop ? `Saved to ${shop.name}` : 'Saved to this device'}</p><h2 className="font-semibold">Recent bills</h2></div>{cloud && (canViewReports || canManageOrders) && <button disabled={historyLoading} onClick={openOrderHistory} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-accent disabled:opacity-50">{historyLoading ? 'Loading…' : 'Order history'}</button>}</div>
        {!todaySales.length ? <div className="px-4 py-10 text-center"><ApperIcon name="Receipt" size={28} className="mx-auto text-muted-foreground" /><p className="mt-3 font-medium">No bills yet today</p><p className="mt-1 text-sm text-muted-foreground">Saved bills will appear here and update the payment totals.</p></div> : (
          <div className="divide-y divide-border">
            {todaySales.slice(0, 8).map((sale) => <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><p className="font-mono text-sm font-semibold">{sale.billNumber}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(sale.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {sale.customer} · {sale.paymentMode}</p><p className="mt-1 text-xs text-muted-foreground">{sale.items.map((item) => `${item.name} ${item.plate || ''} × ${item.qty}`).join(' · ')}</p></div><div className="flex items-center gap-4"><span className="font-semibold tabular-nums">{currency.format(sale.total)}</span>{canPrint && <button onClick={() => printBill(sale)} disabled={Boolean(printingBill)} aria-label={printingBill ? 'Print dialog open' : `Print bill ${sale.billNumber}`} title={printingBill ? 'Finish or close the current print dialog first' : 'Print bill'} className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-accent disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ApperIcon name="Printer" size={17} /></button>}</div></div>)}
          </div>
        )}
      </section>
      {historyOpen && <section className="space-y-3 rounded-xl border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Order history</h2><button onClick={() => setHistoryOpen(false)} className="text-sm underline">Close</button></div><div className="grid gap-2 sm:grid-cols-4"><label className="text-xs">From<input type="date" value={historyFrom} onChange={(event) => setHistoryFrom(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-2" /></label><label className="text-xs">To<input type="date" value={historyTo} onChange={(event) => setHistoryTo(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-2" /></label><label className="text-xs">Payment<select value={historyPaymentMode} onChange={(event) => setHistoryPaymentMode(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-2"><option value="">All modes</option>{paymentModes.map((pm) => <option key={pm}>{pm}</option>)}</select></label><button onClick={openOrderHistory} disabled={historyLoading} className="self-end rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">Apply filters</button></div>{!orderHistory.length ? <p className="py-6 text-center text-sm text-muted-foreground">No orders match these filters.</p> : <div className="divide-y divide-border">{orderHistory.map((sale) => <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-mono text-sm font-semibold">{sale.billNumber} {sale.orderStatus === 'cancelled' ? '· Cancelled' : ''}</p><p className="text-xs text-muted-foreground">{new Date(sale.createdAt).toLocaleString('en-IN')} · {sale.paymentMode} · {sale.customer}</p><p className="text-xs text-muted-foreground">{sale.items.map((item) => `${item.name} ${item.plate || ''} × ${item.qty}`).join(' · ')}</p></div><div className="flex items-center gap-2"><b>{currency.format(sale.total)}</b>{canManageOrders && <button onClick={() => editOrder(sale)} className="rounded border border-border px-3 py-2 text-sm hover:bg-accent">Edit</button>}{canPrint && <button onClick={() => printBill(sale)} className="rounded border border-border px-3 py-2 text-sm hover:bg-accent">Print</button>}</div></div>)}</div>}</section>}
      <p className="text-xs leading-relaxed text-muted-foreground">{cloud && shop ? 'Shop menu and sales sync across signed-in devices. Bills saved while offline stay on this device and sync when the connection returns.' : 'Device-only mode stores menu changes and bills in this browser. Clearing browser data removes them.'}</p>
    </div>
  );
}
