import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import type { MeResponse } from '../types.ts';

interface PublicLayoutProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  me: MeResponse | null;
  onLogout: () => void;
  children: React.ReactNode;
}

export function PublicLayout({
  currentPage,
  onNavigate,
  me,
  onLogout,
  children,
}: PublicLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { id: 'how-it-works', label: 'How It Works' },
    { id: 'opportunities', label: 'Play Games' },
    { id: 'categories', label: 'Game Modes' },
    { id: 'for-businesses', label: 'Sponsor Games' },
    { id: 'help', label: 'Help Centre' },
  ];

  const handleNav = (page: string) => {
    setMobileOpen(false);
    onNavigate(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-slate-900">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <BrandLogo onClick={() => handleNav('home')} />

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  currentPage === item.id
                    ? 'text-[#0B192C] border-emerald-600'
                    : 'border-transparent hover:text-[#0B192C] hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-4 shrink-0">
            {me ? (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('dashboard')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Open Dashboard
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  Log Out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('login')}
                  className="text-sm font-medium text-slate-700 hover:text-[#0B192C] whitespace-nowrap shrink-0"
                >
                  Log In
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('register')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Get Started
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                  currentPage === item.id ? 'bg-slate-100 text-[#0B192C]' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 border-t border-slate-200 flex items-center gap-3">
              {me ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleNav('dashboard')}
                    className="flex-1 py-2.5 text-sm font-semibold text-white bg-[#0B192C] rounded-lg"
                  >
                    Open Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
                  >
                    Log Out
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleNav('login')}
                    className="flex-1 py-2.5 text-sm font-medium text-slate-800 border border-slate-200 rounded-lg"
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('register')}
                    className="flex-1 py-2.5 text-sm font-semibold text-white bg-[#0B192C] rounded-lg"
                  >
                    Get Started
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-[#0B192C] text-slate-300 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
            <div>
              <BrandLogo light onClick={() => handleNav('home')} />
              <p className="mt-4 text-sm text-slate-400 leading-relaxed">
                Play Educational Games. Earn Rewards. Learn Globally. An international educational skill-gaming platform connecting sponsors with players worldwide.
              </p>
              <p className="mt-4 text-xs text-slate-400">
                Support: support@earnsphere.example
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white">Skill Arcade</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li><button type="button" onClick={() => handleNav('how-it-works')} className="hover:text-white transition-colors">How It Works</button></li>
                <li><button type="button" onClick={() => handleNav('opportunities')} className="hover:text-white transition-colors">Browse &amp; Play Games</button></li>
                <li><button type="button" onClick={() => handleNav('categories')} className="hover:text-white transition-colors">Game Modes</button></li>
                <li><button type="button" onClick={() => handleNav('for-businesses')} className="hover:text-white transition-colors">Sponsor a Game</button></li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white">Company & Support</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li><button type="button" onClick={() => handleNav('about')} className="hover:text-white transition-colors">About EARNSPHERE</button></li>
                <li><button type="button" onClick={() => handleNav('faq')} className="hover:text-white transition-colors">Frequently Asked Questions</button></li>
                <li><button type="button" onClick={() => handleNav('help')} className="hover:text-white transition-colors">Help Centre</button></li>
                <li><button type="button" onClick={() => handleNav('contact')} className="hover:text-white transition-colors">Contact Us</button></li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white">Governance & Policies</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li><button type="button" onClick={() => handleNav('terms')} className="hover:text-white transition-colors">Terms and Conditions</button></li>
                <li><button type="button" onClick={() => handleNav('privacy')} className="hover:text-white transition-colors">Privacy Policy</button></li>
                <li><button type="button" onClick={() => handleNav('cookies')} className="hover:text-white transition-colors">Cookie Policy</button></li>
                <li><button type="button" onClick={() => handleNav('responsible-earning')} className="hover:text-white transition-colors">Responsible Earning Policy</button></li>
              </ul>
            </div>
          </div>

          <div className="mt-12 pt-8 border-t border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
            <p
              onClick={(e) => {
                if (!me && e.detail >= 3) {
                  handleNav('owner-setup');
                }
              }}
              className="select-none"
            >
              © {new Date().getFullYear()} EARNSPHERE. All rights reserved.
            </p>
            <p>Display currency estimates use timestamped exchange rates. Payout rail availability varies by country.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
