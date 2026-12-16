import { NavLink, Outlet } from 'react-router-dom';
import { useOwnerLayoutData } from '@/hooks/useOwnerLayoutData';
import UserMenu from '@/components/UserMenu';
import ApperIcon from '@/components/ApperIcon';

export default function OwnerLayout() {
  const { navItems, displayName } = useOwnerLayoutData();

  return (
    <div className="min-h-screen bg-background text-foreground md:grid md:grid-cols-[224px_1fr]">
      <aside className="bg-foreground text-background md:sticky md:top-0 md:h-screen">
        <div className="flex items-center gap-3 border-b border-background/15 px-5 py-5">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-highlight text-highlight-foreground">
            <ApperIcon name="Soup" size={21} />
          </div>
          <div>
            <p className="font-semibold tracking-tight">Momo Counter</p>
            <p className="text-xs text-background/65">Shop POS</p>
          </div>
        </div>
        <nav className="flex gap-2 overflow-x-auto p-3 md:flex-col">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `flex min-w-fit items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight ${isActive ? 'bg-background/15 text-background' : 'text-background/70 hover:bg-background/10 hover:text-background'}`
              }
            >
              <ApperIcon name={item.icon || 'Circle'} size={17} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="hidden border-t border-background/15 px-5 py-4 text-xs text-background/60 md:block">
          Ready for today, {displayName || 'team'}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background/95 px-5 backdrop-blur md:px-8">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">Counter workspace</p>
            <p className="text-sm font-semibold">Offline-ready sales</p>
          </div>
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-[1440px] p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
