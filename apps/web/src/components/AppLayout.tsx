import { Link, NavLink, Outlet } from "react-router-dom";
import { Mark } from "@/components/Mark";
import { cn } from "@/lib/utils";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "inline-flex items-center rounded-xl px-3 py-2 text-sm font-medium pointer-coarse:py-3 text-muted-foreground transition-colors hover:text-foreground",
    isActive && "bg-secondary text-foreground",
  );

// `base` is the path the links start from: "" for the main game, "/sandbox"
// for the idle-builder prototype.
export function AppLayout({ base = "" }: { base?: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link
            to={base || "/"}
            className="flex items-center gap-2.5 text-lg font-semibold tracking-tight pointer-coarse:min-h-11"
          >
            <Mark className="size-7" />
            <span>City Settlers</span>
          </Link>
          <nav className="flex items-center gap-1" aria-label="Main navigation">
            <NavLink to={`${base}/join`} className={navLinkClass}>
              Join game
            </NavLink>
            <NavLink to={`${base}/teach`} className={navLinkClass}>
              Teach
            </NavLink>
          </nav>
        </div>
      </header>

      <main className="flex flex-1">
        <Outlet />
      </main>

      <footer className="border-t">
        <p className="mx-auto w-full max-w-6xl px-5 py-5 text-sm text-muted-foreground sm:px-8">
          City Settlers is made with the Civic Design Center in Nashville.
        </p>
      </footer>
    </div>
  );
}
