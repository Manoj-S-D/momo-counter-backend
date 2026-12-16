import { useMemo, useState } from 'react';
import ApperIcon from '@/components/ApperIcon';

export const route = { path: '/', layout: 'owner', access: 'authenticated' };
export const nav = { label: 'Counter', icon: 'ShoppingBasket', order: 1 };

const MENU = [
  { id: 'veg-steamed', name: 'Veg Steamed Momos', category: 'Veg', price: 80, icon: 'Leaf' },
  { id: 'veg-fried', name: 'Veg Fried Momos', category: 'Veg', price: 100, icon: 'Leaf' },
  { id: 'paneer', name: 'Paneer Momos', category: 'Veg', price: 120, icon: 'Leaf' },
  { id: 'chicken-steamed', name: 'Chicken Steamed Momos', category: 'Chicken', price: 120, icon: 'Drumstick' },
  { id: 'chicken-fried', name: 'Chicken Fried Momos', category: 'Chicken', price: 140, icon: 'Drumstick' },
  { id: 'tandoori', name: 'Tandoori Momos', category: 'Special', price: 160, icon: 'Flame' },
  { id: 'chilli', name: 'Chilli Momos', category: 'Special', price: 150, icon: 'Flame' },
  { id: 'soup', name: 'Momo Soup', category: 'Sides', price: 50, icon: 'Soup' },
  { id: 'cold-drink', name: 'Cold Drink', category: 'Sides', price: 30, icon: 'CupSoda' },
];

const PAYMENT_MODES = ['Cash', 'UPI', 'Swiggy'];
const storageKey = 'momo-counter-sales-v1';
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

function loadSales() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || '[]');
  } catch {
    return [];
  }
}

function getBillNumber(sales) {
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const count = sales.filter((sale) => sale.billNumber?.startsWith(day)).length + 1;
  return `${day}-${String(count).padStart(3, '0')}`;
}

export default function Home() {
  const [sales, setSales] = useState(loadSales);
  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState('Cash');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [customer, setCustomer] = useState('');
  const [notice, setNotice] = useState('');

  const categories = ['All', ...new Set(MENU.map((item) => item.category))];
  const visibleMenu = MENU.filter((item) =>
    (category === 'All' || item.category === category) &&
    item.name.toLowerCase().includes(search.toLowerCase())
  );
  const total = cart.reduce((sum, row) => sum + row.price * row.qty, 0);
  const todayKey = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter((sale) => sale.createdAt.slice(0, 10) === todayKey);
  const paymentTotals = PAYMENT_MODES.map((payment) => ({
    payment,
    amount: todaySales.filter((sale) => sale.paymentMode === payment).reduce((sum, sale) => sum + sale.total, 0),
    count: todaySales.filter((sale) => sale.paymentMode === payment).length,
  }));

  const addItem = (item) => {
    setCart((current) => {
      const found = current.find((row) => row.id === item.id);
      return found
        ? current.map((row) => row.id === item.id ? { ...row, qty: row.qty + 1 } : row)
        : [...current, { ...item, qty: 1 }];
    });
  };

  const changeQty = (id, delta) => {
    setCart((current) => current
      .map((row) => row.id === id ? { ...row, qty: row.qty + delta } : row)
      .filter((row) => row.qty > 0));
  };

  const saveSale = () => {
    if (!cart.length) return;
    const bill = {
      id: crypto.randomUUID(),
      billNumber: getBillNumber(sales),
      createdAt: new Date().toISOString(),
      customer: customer.trim() || 'Walk-in customer',
      paymentMode: mode,
      items: cart.map(({ id, name, price, qty }) => ({ id, name, price, qty })),
      total,
    };
    const next = [bill, ...sales];
    localStorage.setItem(storageKey, JSON.stringify(next));
    setSales(next);
    setCart([]);
    setCustomer('');
    setNotice(`Bill ${bill.billNumber} saved on this device.`);
    window.setTimeout(() => setNotice(''), 3500);
  };

  const printBill = (sale) => {
    const rows = sale.items.map((item) =>
      `<tr><td>${item.name} × ${item.qty}</td><td style="text-align:right">₹${item.price * item.qty}</td></tr>`
    ).join('');
    const receipt = window.open('', '_blank', 'width=420,height=640');
    if (!receipt) {
      window.print();
      return;
    }
    receipt.document.write(`<!doctype html><html><head><title>Bill ${sale.billNumber}</title><style>body{font:14px Arial,sans-serif;max-width:340px;margin:24px auto;color:#222}h1{text-align:center;font-size:21px;margin-bottom:4px}.muted{text-align:center;color:#666;font-size:12px}hr{border:0;border-top:1px dashed #aaa;margin:16px 0}table{width:100%;border-collapse:collapse}td{padding:6px 0}.total{font-size:18px;font-weight:bold}.foot{text-align:center;font-size:12px;margin-top:22px}@media print{button{display:none}}</style></head><body><h1>Momo Counter</h1><p class="muted">Customer Bill</p><hr/><p>Bill: ${sale.billNumber}<br/>Date: ${new Date(sale.createdAt).toLocaleString('en-IN')}<br/>Customer: ${sale.customer}<br/>Paid via: ${sale.paymentMode}</p><hr/><table>${rows}<tr><td class="total">Total</td><td class="total" style="text-align:right">₹${sale.total}</td></tr></table><hr/><p class="foot">Thank you! Visit again.</p><script>window.onload=()=>window.print()<\/script></body></html>`);
    receipt.document.close();
  };

  const latest = todaySales[0];

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-muted-foreground">Good food, clean books.</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Counter</h1>
          <p className="mt-2 text-sm text-muted-foreground">Build an order, choose how it was paid, then save or print the bill.</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs font-medium text-success">
          <span className="h-2 w-2 rounded-full bg-success" />
          Saved locally on this device
        </div>
      </section>

      {notice && (
        <div role="status" className="flex items-center justify-between rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">
          <span>{notice}</span>
          {latest && <button onClick={() => printBill(latest)} className="font-semibold underline underline-offset-4">Print bill</button>}
        </div>
      )}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">Search menu</span>
              <ApperIcon name="Search" size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a momo or drink…" className="h-11 w-full rounded-lg border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {categories.map((item) => (
                <button key={item} onClick={() => setCategory(item)} className={`rounded-lg border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${category === item ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent'}`}>
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMenu.map((item) => (
              <button key={item.id} onClick={() => addItem(item)} className="group flex min-h-28 flex-col justify-between rounded-xl border border-border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="flex w-full items-start justify-between gap-3">
                  <div>
                    <span className="mb-2 inline-flex rounded-md bg-secondary px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-secondary-foreground">{item.category}</span>
                    <p className="font-semibold leading-snug">{item.name}</p>
                  </div>
                  <ApperIcon name={item.icon} size={18} className="shrink-0 text-primary" />
                </div>
                <p className="mt-3 font-semibold tabular-nums">{currency.format(item.price)}</p>
              </button>
            ))}
            {!visibleMenu.length && <p className="col-span-full rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No menu items match. Try another search or category.</p>}
          </div>
        </div>

        <aside className="rounded-2xl border border-border bg-card p-4 shadow-sm xl:sticky xl:top-24 xl:h-fit">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Current order</p>
              <h2 className="mt-1 text-xl font-bold">New bill</h2>
            </div>
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">{cart.reduce((sum, row) => sum + row.qty, 0)} items</span>
          </div>
          <label className="mt-4 block text-xs font-medium text-muted-foreground">
            Customer (optional)
            <input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Walk-in customer" className="mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <div className="my-4 max-h-64 space-y-3 overflow-y-auto border-y border-border py-4">
            {!cart.length && <p className="py-5 text-center text-sm text-muted-foreground">Tap a menu item to start an order.</p>}
            {cart.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{row.name}</p>
                  <p className="text-xs text-muted-foreground">{currency.format(row.price)} each</p>
                </div>
                <div className="flex items-center gap-2">
                  <button aria-label={`Remove one ${row.name}`} onClick={() => changeQty(row.id, -1)} className="grid h-8 w-8 place-items-center rounded-md border border-border hover:bg-accent"><ApperIcon name="Minus" size={14} /></button>
                  <span className="w-5 text-center text-sm tabular-nums">{row.qty}</span>
                  <button aria-label={`Add one ${row.name}`} onClick={() => changeQty(row.id, 1)} className="grid h-8 w-8 place-items-center rounded-md border border-border hover:bg-accent"><ApperIcon name="Plus" size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payment mode</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {PAYMENT_MODES.map((item) => (
                <button key={item} onClick={() => setMode(item)} className={`rounded-lg border px-2 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === item ? 'border-highlight bg-highlight text-highlight-foreground' : 'border-border hover:bg-accent'}`}>
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5 flex items-end justify-between">
            <span className="text-sm text-muted-foreground">Bill total</span>
            <span className="metric-value text-4xl font-bold tabular-nums">{currency.format(total)}</span>
          </div>
          <button onClick={saveSale} disabled={!cart.length} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ApperIcon name="ReceiptText" size={18} />
            Save bill on device
          </button>
        </aside>
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-sm text-muted-foreground">Today at a glance</p>
            <h2 className="text-xl font-bold">Sales by payment mode</h2>
          </div>
          <span className="text-sm text-muted-foreground">{todaySales.length} bills</span>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {paymentTotals.map(({ payment, amount, count }) => (
            <div key={payment} className="flex items-end justify-between rounded-xl border border-border bg-card px-4 py-4">
              <div>
                <p className="text-sm font-medium">{payment}</p>
                <p className="mt-1 text-xs text-muted-foreground">{count} bills</p>
              </div>
              <p className="metric-value text-2xl font-bold tabular-nums">{currency.format(amount)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Saved to this device</p>
            <h2 className="font-semibold">Recent bills</h2>
          </div>
          <span className="text-xs text-muted-foreground">Newest first</span>
        </div>
        {!todaySales.length ? (
          <div className="px-4 py-10 text-center">
            <ApperIcon name="Receipt" size={28} className="mx-auto text-muted-foreground" />
            <p className="mt-3 font-medium">No bills yet today</p>
            <p className="mt-1 text-sm text-muted-foreground">Saved bills will appear here and update the payment totals.</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {todaySales.slice(0, 8).map((sale) => (
              <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-mono text-sm font-semibold">{sale.billNumber}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{new Date(sale.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {sale.customer} · {sale.paymentMode}</p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-semibold tabular-nums">{currency.format(sale.total)}</span>
                  <button onClick={() => printBill(sale)} aria-label={`Print bill ${sale.billNumber}`} className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ApperIcon name="Printer" size={17} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="text-xs leading-relaxed text-muted-foreground">Offline note: bills remain in this browser on this device. Keep a backup of your browser data; clearing site data will remove saved bills.</p>
    </div>
  );
}
