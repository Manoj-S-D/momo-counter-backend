import { Outlet } from 'react-router-dom';
import ThemeToggle from '@/components/ThemeToggle';

export default function PublicLayout() {
  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto flex w-full max-w-[1440px] justify-end px-4 pt-4 sm:px-6 lg:px-8">
        <ThemeToggle />
      </div>
      <main className="mx-auto w-full max-w-[1440px] px-4 pb-8 pt-4 sm:px-6 md:pt-5 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
