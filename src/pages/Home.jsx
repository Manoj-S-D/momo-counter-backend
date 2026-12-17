import { useState } from 'react';
import ApperIcon from '@/components/ApperIcon';

export const route = { path: '/', layout: 'owner', access: 'authenticated' };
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

const PAYMENT_MODES = ['Cash', 'UPI', 'Swiggy'];
const salesKey = 'momo-counter-sales-v1';
const menuKey = 'momo-counter-menu-v1';
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

function loadLocal(key, fallback) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    return saved ?? fallback;
  } catch {
    return fallback;
  }
}

function getBillNumber(sales) {
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const count = sales.filter((sale) => sale.billNumber?.startsWith(day)).length + 1;
  return `${day}-${String(count).padStart(3, '0')}`;
}

export default function Home() {
  const [sales, setSales] = useState(() => loadLocal(salesKey, []));
  const [menu, setMenu] = useState(() => loadLocal(menuKey, DEFAULT_MENU));
  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState('Cash');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [customer, setCustomer] = useState('');
  const [notice, setNotice] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [printerMethod, setPrinterMethod] = useState(() => loadLocal('momo-counter-printer-method-v1', 'USB'));
  const [paperWidth, setPaperWidth] = useState(() => loadLocal('momo-counter-printer-width-v1', 58));
  const [editingId, setEditingId] = useState(null);
  const [removingId, setRemovingId] = useState(null);
  const [draft, setDraft] = useState({ name: '', category: 'Veg', halfPrice: '', fullPrice: '' });

  const categories = ['All', ...new Set(menu.map((item) => item.category))];
  const visibleMenu = menu.filter((item) =>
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

  const addItem = (item, plate) => {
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

  const saveSale = () => {
    if (!cart.length) return;
    const bill = {
      id: crypto.randomUUID(),
      billNumber: getBillNumber(sales),
      createdAt: new Date().toISOString(),
      customer: customer.trim() || 'Walk-in customer',
      paymentMode: mode,
      items: cart.map(({ name, plate, price, qty }) => ({ name, plate, price, qty })),
      total,
    };
    const next = [bill, ...sales];
    localStorage.setItem(salesKey, JSON.stringify(next));
    setSales(next);
    setCart([]);
    setCustomer('');
    setNotice(`Bill ${bill.billNumber} saved on this device.`);
    window.setTimeout(() => setNotice(''), 3500);
  };

  const saveMenuItem = (event) => {
    event.preventDefault();
    const item = {
      id: editingId || crypto.randomUUID(),
      name: draft.name.trim(),
      category: draft.category,
      halfPrice: Number(draft.halfPrice),
      fullPrice: Number(draft.fullPrice),
      icon: draft.category === 'Chicken' ? 'Drumstick' : draft.category === 'Special' ? 'Flame' : draft.category === 'Sides' ? 'Soup' : 'Leaf',
    };
    const next = editingId ? menu.map((entry) => entry.id === editingId ? item : entry) : [...menu, item];
    setMenu(next);
    localStorage.setItem(menuKey, JSON.stringify(next));
    setDraft({ name: '', category: 'Veg', halfPrice: '', fullPrice: '' });
    setEditingId(null);
    setNotice(`${item.name} saved to menu.`);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setDraft({ name: item.name, category: item.category, halfPrice: item.halfPrice, fullPrice: item.fullPrice });
  };

  const removeMenuItem = (item) => {
    const next = menu.filter((entry) => entry.id !== item.id);
    setMenu(next);
    localStorage.setItem(menuKey, JSON.stringify(next));
    setRemovingId(null);
    setNotice(`${item.name} removed from menu.`);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const printBill = (sale) => {
    const rows = sale.items.map((item) =>
      `<tr><td>${item.name} — ${item.plate} × ${item.qty}</td><td style="text-align:right">₹${item.price * item.qty}</td></tr>`
    ).join('');
    const receipt = window.open('', '_blank', 'width=420,height=640');
    if (!receipt) {
      window.print();
      return;
    }
    receipt.document.write(`<!doctype html><html><head><title>Bill ${sale.billNumber}</title><style>@page{size:${paperWidth}mm auto;margin:2mm}body{font:14px Arial,sans-serif;width:${paperWidth - 4}mm;max-width:100%;margin:4mm auto;color:#222}h1{text-align:center;font-size:21px;margin-bottom:4px}.muted{text-align:center;color:#666;font-size:12px}hr{border:0;border-top:1px dashed #aaa;margin:16px 0}table{width:100%;border-collapse:collapse}td{padding:6px 0}.total{font-size:18px;font-weight:bold}.foot{text-align:center;font-size:12px;margin-top:22px}</style></head><body><h1>Momo Counter</h1><p class="muted">Customer Bill</p><hr/><p>Bill: ${sale.billNumber}<br/>Date: ${new Date(sale.createdAt).toLocaleString('en-IN')}<br/>Customer: ${sale.customer}<br/>Paid via: ${sale.paymentMode}</p><hr/><table>${rows}<tr><td class="total">Total</td><td class="total" style="text-align:right">₹${sale.total}</td></tr></table><hr/><p class="foot">Thank you! Visit again.</p></body></html>`);
    receipt.document.close();
    receipt.focus();
    receipt.print();
  };

  const testPrint = () => printBill({
    billNumber: 'PRINTER-TEST',
    createdAt: new Date().toISOString(),
    customer: 'Printer setup test',
    paymentMode: printerMethod,
    items: [{ name: 'Test momo', plate: 'Full', qty: 1, price: 1 }],
    total: 1,
  });

  const latest = todaySales[0];

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-muted-foreground">Good food, clear books.</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Counter</h1>
          <p className="mt-2 text-sm text-muted-foreground">Choose a half or full plate, then select how the customer paid.</p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          <button onClick={() => setPrinterOpen((open) => !open)} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ApperIcon name="Printer" size={17} />
            {printerOpen ? 'Close printer setup' : 'Printer setup'}
          </button>
          <button onClick={() => setMenuOpen((open) => !open)} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ApperIcon name="Settings2" size={17} />
            {menuOpen ? 'Close menu setup' : 'Manage menu'}
          </button>
        </div>
      </section>

      {notice && (
        <div role="status" className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      {printerOpen && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><ApperIcon name="Printer" size={19} /></div>
            <div>
              <h2 className="text-xl font-bold">Printer setup</h2>
              <p className="text-sm text-muted-foreground">Select the printer type you plan to use. The connection itself is managed by Android’s installed print service.</p>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { name: 'USB', icon: 'Cable', detail: 'Connect through a USB OTG adapter. Android may need a compatible printer app or print service.' },
              { name: 'Bluetooth', icon: 'Bluetooth', detail: 'Pair the printer in Android Settings first. Some thermal models need their maker’s print service.' },
              { name: 'Wi-Fi / Ethernet', icon: 'Wifi', detail: 'Connect the printer and phone to the same network, then add it through Android’s print service.' },
            ].map((option) => (
              <button key={option.name} onClick={() => savePrinterMethod(option.name)} className={`rounded-xl border-2 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${printerMethod === option.name ? 'border-highlight bg-highlight/10' : 'border-border hover:bg-accent'}`}>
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
          <div className="mt-4 rounded-lg bg-muted/60 p-4 text-sm leading-relaxed">
            <p className="font-semibold">How printing works</p>
            <p className="mt-1 text-muted-foreground">Connect or pair the printer in Android, and install its print service if needed. Print test receipt opens the Android/browser print screen so you can select the printer. USB OTG, Bluetooth, and Wi-Fi work only when the printer’s Android print service supports that connection. The app cannot silently pair or send generic commands to every printer.</p>
          </div>
        </section>
      )}

      {menuOpen && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><ApperIcon name="Utensils" size={19} /></div>
            <div>
              <h2 className="text-xl font-bold">Menu setup</h2>
              <p className="text-sm text-muted-foreground">Add dishes, update prices, or remove items. Changes are saved on this device.</p>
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
            {!visibleMenu.length && <p className="col-span-full rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No menu items match. Try another search or category.</p>}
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
              {PAYMENT_MODES.map((item) => <button key={item} onClick={() => setMode(item)} className={`rounded-lg border px-2 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === item ? 'border-highlight bg-highlight text-highlight-foreground' : 'border-border hover:bg-accent'}`}>{item}</button>)}
            </div>
          </div>
          <div className="mt-5 flex items-end justify-between"><span className="text-sm text-muted-foreground">Bill total</span><span className="metric-value text-4xl font-bold tabular-nums">{currency.format(total)}</span></div>
          <button onClick={saveSale} disabled={!cart.length} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ApperIcon name="ReceiptText" size={18} />Save bill on device</button>
        </aside>
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between"><div><p className="text-sm text-muted-foreground">Today at a glance</p><h2 className="text-xl font-bold">Sales by payment mode</h2></div><span className="text-sm text-muted-foreground">{todaySales.length} bills</span></div>
        <div className="grid gap-3 md:grid-cols-3">
          {paymentTotals.map(({ payment, amount, count }) => <div key={payment} className="flex items-end justify-between rounded-xl border border-border bg-card px-4 py-4"><div><p className="text-sm font-medium">{payment}</p><p className="mt-1 text-xs text-muted-foreground">{count} bills</p></div><p className="metric-value text-2xl font-bold tabular-nums">{currency.format(amount)}</p></div>)}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-4"><div><p className="text-xs uppercase tracking-wider text-muted-foreground">Saved to this device</p><h2 className="font-semibold">Recent bills</h2></div><span className="text-xs text-muted-foreground">Newest first</span></div>
        {!todaySales.length ? <div className="px-4 py-10 text-center"><ApperIcon name="Receipt" size={28} className="mx-auto text-muted-foreground" /><p className="mt-3 font-medium">No bills yet today</p><p className="mt-1 text-sm text-muted-foreground">Saved bills will appear here and update the payment totals.</p></div> : (
          <div className="divide-y divide-border">
            {todaySales.slice(0, 8).map((sale) => <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><p className="font-mono text-sm font-semibold">{sale.billNumber}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(sale.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {sale.customer} · {sale.paymentMode}</p><p className="mt-1 text-xs text-muted-foreground">{sale.items.map((item) => `${item.name} ${item.plate || ''} × ${item.qty}`).join(' · ')}</p></div><div className="flex items-center gap-4"><span className="font-semibold tabular-nums">{currency.format(sale.total)}</span><button onClick={() => printBill(sale)} aria-label={`Print bill ${sale.billNumber}`} className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ApperIcon name="Printer" size={17} /></button></div></div>)}
          </div>
        )}
      </section>
      <p className="text-xs leading-relaxed text-muted-foreground">Offline note: menu changes and bills are saved in this browser on this device. Clearing browser data removes locally saved changes and bills.</p>
    </div>
  );
}
