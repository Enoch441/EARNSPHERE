import React, { useState } from 'react';
import { Menu, X, LogOut, Globe } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import type { MeResponse } from '../types.ts';

export interface NavSection {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

interface PortalShellProps {
  portalTitle: string;
  sections: NavSection[];
  activeSection: string;
  onSelectSection: (id: string) => void;
  me: MeResponse;
  onGoPublic: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function PortalShell({
  portalTitle,
  sections,
  activeSection,
  onSelectSection,
  me,
  onGoPublic,
  onLogout,
  children,
}: PortalShellProps) {
  const [mobileMenu, setMobileMenu] = useState(false);

  const currentLabel = sections.find((s) => s.id === activeSection)?.label || 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B192C] text-slate-200">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
        <BrandLogo light onClick={onGoPublic} />
      </div>

      <div className="px-5 py-3 border-b border-slate-800/80 text-xs text-slate-400">
        <p className="font-medium text-white truncate">{me.user.fullName}</p>
        <p className="truncate mt-0.5 capitalize">{me.user.role} Workspace · {me.user.countryCode} · {me.user.preferredCurrency}</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {sections.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => {
                onSelectSection(sec.id);
                setMobileMenu(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-600/30'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                {sec.icon}
                <span className="truncate">{sec.label}</span>
              </span>
              {sec.badge !== undefined && sec.badge > 0 && (
                <span className="font-mono text-[11px] text-emerald-300 tabular-nums">{sec.badge}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-800 space-y-1">
        <button
          type="button"
          onClick={onGoPublic}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <Globe className="w-4 h-4 shrink-0" />
          <span>Public Marketplace</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-slate-900">
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileMenu(false)}
          />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Open menu"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>{portalTitle}</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-[#0B192C]">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs">
            {!me.user.emailVerified && (
              <button
                type="button"
                onClick={() => onSelectSection('profile')}
                className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-medium whitespace-nowrap"
              >
                Verify Email Required
              </button>
            )}
            <span className="hidden sm:inline text-slate-500 truncate max-w-[200px]">
              {me.user.email}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
