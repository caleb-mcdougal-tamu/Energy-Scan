import React from "react";
import { Outlet, Link, useLocation } from "react-router-dom";
import { ScanText, LogOut, Settings } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import SettingsDialog, { openSettings } from "@/components/SettingsDialog";
import { cn } from "@/lib/utils";

export default function Layout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const initial = (user?.full_name || user?.email || "?").trim()[0]?.toUpperCase();
  // The equipment list is a wide table, so it gets more room on a desktop.
  const wide = pathname.endsWith("/list");
  const width = wide ? "max-w-6xl" : "max-w-2xl";

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-neutral-200">
        <div className={cn("mx-auto px-4 h-14 flex items-center justify-between", width)}>
          <Link to="/" className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-neutral-900 text-white">
              <ScanText className="h-4 w-4" />
            </span>
            <span className="font-semibold tracking-tight text-neutral-900">EnergyScan</span>
          </Link>
          <div className="flex items-center gap-1">
            <button
              onClick={openSettings}
              className="grid h-9 w-9 place-items-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Settings"
            >
              <Settings className="h-5 w-5" />
            </button>
            {user && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-neutral-200 text-sm font-medium text-neutral-700"
                    aria-label="Account"
                  >
                    {user.photo_url ? (
                      <img src={user.photo_url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    ) : (
                      initial
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="font-normal">
                    <p className="text-sm font-medium text-neutral-900">{user.full_name}</p>
                    <p className="text-xs text-neutral-500">{user.email}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={openSettings}>
                    <Settings className="h-4 w-4" /> Settings
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={logout}>
                    <LogOut className="h-4 w-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>
      <main className={cn("mx-auto px-4 py-5 pb-24", width)}>
        <Outlet />
      </main>
      <SettingsDialog />
    </div>
  );
}
