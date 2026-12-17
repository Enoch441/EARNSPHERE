import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Search,
  CheckCircle2,
  ShieldCheck,
  Globe2,
  Building2,
  Wallet,
  Gamepad2,
} from 'lucide-react';
import { ResilientImage } from '../components/BrandLogo.tsx';
import { GameTaskPlayer } from '../components/GameTaskPlayer.tsx';
import {
  HERO_EDU_GAMES_IMAGE,
  EDU_GAME_WORD_ART,
  EDU_GAME_LOGIC_ART,
  getGameArtwork,
} from '../lib/gameMedia.ts';
import { apiRequest, formatMoney } from '../lib/api.ts';
import type { BootstrapData, PublicTask } from '../types.ts';

interface PublicPagesProps {
  page: string;
  bootstrap: BootstrapData;
  onNavigate: (page: string, opts?: { registerRole?: 'member' | 'business' }) => void;
}

const FAQ_ITEMS = [
  {
    q: 'Does EARNSPHERE charge players to join or play educational games?',
    a: 'No. Player registration and ordinary educational game challenges are completely free. EARNSPHERE earns revenue from sponsor campaign fees, optional featured game placements, sponsor subscriptions, and verified educational partner integrations.',
  },
  {
    q: 'How do players earn money from the educational games?',
    a: 'Select an active educational game in your Player Workspace, reach the passing mastery score (such as 5/6 in Mental Math Mastery, all 3 Spatial Coordinate levels, 6/8 in the STEM & World Knowledge Arena, 4/5 in Academic Vocabulary Lab, or 4/5 in Sequence Logic Lab), and claim your verified score telemetry. Approved wins credit your multi-currency wallet ledger.',
  },
  {
    q: 'Are rewards won by pure luck or by learning and skill?',
    a: 'Every EARNSPHERE challenge is 100% educational and skill-based—evaluating arithmetic fluency, STEM and world geography knowledge, academic vocabulary, spatial memory coordinates, and mathematical pattern logic rather than chance.',
  },
  {
    q: 'Why can I view game rewards in my local currency even if local payouts are unavailable?',
    a: 'Country eligibility, preferred display currency, and verified local payout rails are configured independently. Display currency conversions use timestamped exchange rates for clarity, while local payout methods unlock after a regional payment rail is verified.',
  },
  {
    q: 'How does the referral program work?',
    a: 'When enabled by the platform owner, referrals only qualify for a bonus after the invited player wins and completes verified educational challenges—never simply for registering an account.',
  },
];

export function PublicPages({ page, bootstrap, onNavigate }: PublicPagesProps) {
  const [tasks, setTasks] = useState<PublicTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [practiceTask, setPracticeTask] = useState<PublicTask | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterCountry, setFilterCountry] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Sponsor / Business calculator state
  const [calcRewardUsd, setCalcRewardUsd] = useState(4.5);
  const [calcCompletions, setCalcCompletions] = useState(100);

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMsg, setContactMsg] = useState('');
  const [contactStatus, setContactStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingContact, setSubmittingContact] = useState(false);

  useEffect(() => {
    if (page === 'opportunities' || page === 'home') {
      setLoadingTasks(true);
      const params = new URLSearchParams();
      if (filterCat) params.set('category', filterCat);
      if (filterCountry) params.set('country', filterCountry);
      if (searchQ) params.set('q', searchQ);
      apiRequest<{ tasks: PublicTask[] }>(`/api/public/tasks?${params.toString()}`)
        .then((res) => setTasks(res.tasks))
        .catch(() => setTasks([]))
        .finally(() => setLoadingTasks(false));
    }
  }, [page, filterCat, filterCountry, searchQ]);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingContact(true);
    setContactStatus(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/public/contact', {
        method: 'POST',
        body: {
          name: contactName,
          email: contactEmail,
          subject: contactSubject,
          message: contactMsg,
        },
      });
      setContactStatus({ type: 'ok', text: res.message });
      setContactName('');
      setContactEmail('');
      setContactSubject('');
      setContactMsg('');
    } catch (err) {
      setContactStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send inquiry.' });
    } finally {
      setSubmittingContact(false);
    }
  };

  if (page === 'home') {
    const { liveStats, settings, categories } = bootstrap;
    return (
      <div>
        {settings.announcementBanner && (
          <div className="bg-[#0B192C] text-slate-200 border-b border-slate-800">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 text-xs flex items-center justify-between gap-4">
              <p>{settings.announcementBanner}</p>
              <button
                type="button"
                onClick={() => onNavigate('opportunities')}
                className="text-emerald-400 hover:text-emerald-300 font-medium whitespace-nowrap shrink-0"
              >
                Play games
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold tracking-wider uppercase text-emerald-700">
                  Play-to-Earn Educational Skill Games
                </p>
                <h1 className="mt-3 font-display text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-tight text-[#0B192C] leading-[1.12] [text-wrap:balance]">
                  Learn Through Games. Win Verified Rewards.
                </h1>
                <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  {settings.homepageHeroSubcopy ||
                    'Play educational skill games—covering mental arithmetic, STEM & world facts, academic vocabulary, spatial coordinates, and mathematical patterns—backed by a multi-currency financial ledger.'}
                </p>

                <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('register', { registerRole: 'member' })}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Join as a Player
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('opportunities')}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-[#0B192C] bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Play Educational Games
                  </button>
                </div>

                <p className="mt-4 text-xs text-slate-500">
                  Free player registration · Instant educational practice · Auditable reward wallet ledger
                </p>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[280px] lg:min-h-[400px] rounded-xl overflow-hidden border border-slate-200">
                  <ResilientImage
                    src={HERO_EDU_GAMES_IMAGE}
                    alt="Interactive educational games featuring math tiles, coordinate memory grids, geometry puzzles, and planetary science cards"
                    fallbackTitle="Educational Skill Games & Verified Rewards"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Live Database Activity Strip */}
            <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <p className="text-xs font-medium text-slate-500">Supported Regions</p>
                <p className="mt-1 text-2xl font-bold text-[#0B192C] tabular-nums">{liveStats.enabledCountries}</p>
                <p className="text-xs text-slate-500 mt-0.5">Configured countries</p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Registered Players</p>
                <p className="mt-1 text-2xl font-bold text-[#0B192C] tabular-nums">{liveStats.registeredMembers}</p>
                <p className="text-xs text-slate-500 mt-0.5">Live player accounts</p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Verified Sponsors</p>
                <p className="mt-1 text-2xl font-bold text-[#0B192C] tabular-nums">{liveStats.verifiedBusinesses}</p>
                <p className="text-xs text-slate-500 mt-0.5">Approved game sponsors</p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Active Game Challenges</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                  {liveStats.liveActiveTasks + liveStats.demoActiveTasks}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Ready to play now</p>
              </div>
            </div>
          </div>
        </section>

        {/* Live Playable Skill Games Showcase */}
        <section className="py-16 lg:py-20 bg-[#F8F9FA] border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Educational Game Arcade</p>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
                  Educative Skill Challenges With Real Payouts
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-2xl">
                  Try any learning game in free Practice Mode right here, or join as a Player to beat the target score and earn into your wallet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('opportunities')}
                className="text-sm font-semibold text-[#0B192C] hover:text-emerald-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                View all games <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {practiceTask && (
              <GameTaskPlayer
                task={practiceTask}
                rewardDisplay={formatMoney(practiceTask.reward_minor, practiceTask.currency_code, bootstrap.currencies)}
                busy={false}
                practiceMode
                onPracticeSignUp={() => onNavigate('register', { registerRole: 'member' })}
                onCancel={() => setPracticeTask(null)}
                onSubmitWin={async () => {
                  onNavigate('register', { registerRole: 'member' });
                }}
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {tasks.slice(0, 6).map((t) => {
                const art = getGameArtwork(t);
                return (
                  <div key={t.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="aspect-[4/3] w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                        <ResilientImage
                          src={art.src}
                          alt={art.alt}
                          fallbackTitle={art.fallbackTitle}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>{art.subject}</span>
                          <span>~{t.estimated_minutes} min · {t.remaining_slots} left</span>
                        </div>
                        <h3 className="mt-2 font-display text-base font-bold text-[#0B192C] leading-snug">{t.title}</h3>
                        <p className="mt-2 text-xs text-slate-600 leading-relaxed line-clamp-3">{t.description}</p>
                      </div>
                    </div>

                    <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] text-slate-500">Win Reward</p>
                        <p className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                          {formatMoney(t.reward_minor, t.currency_code, bootstrap.currencies)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPracticeTask(t)}
                          className="px-3 py-2 text-xs font-medium text-[#0B192C] border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                        >
                          Practice
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('login')}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                        >
                          Play &amp; Earn
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Three-step explanation */}
        <section className="py-16 lg:py-20 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
                How Players Learn &amp; Earn Money Playing Games
              </h2>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600">
                Every educational challenge teaches measurable academic or cognitive skills on clear passing targets before rewards credit your wallet.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-[#F8F9FA] p-6 rounded-xl border border-slate-200">
                <p className="text-xs font-semibold text-emerald-700">01. Pick an Educational Subject</p>
                <h3 className="mt-2 font-display text-lg font-semibold text-[#0B192C]">
                  5 Interactive Learning Modes
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Join free and explore Mental Math Mastery, Spatial Memory Coordinates, STEM &amp; World Knowledge, Academic Vocabulary Lab, and Sequence Logic challenges.
                </p>
              </div>
              <div className="bg-[#F8F9FA] p-6 rounded-xl border border-slate-200">
                <p className="text-xs font-semibold text-emerald-700">02. Solve &amp; Master Concepts</p>
                <h3 className="mt-2 font-display text-lg font-semibold text-[#0B192C]">
                  Verified Learning Completion
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Learn directly from built-in explanations, subject clues, and mathematical rules as you reach the required score against the timer.
                </p>
              </div>
              <div className="bg-[#F8F9FA] p-6 rounded-xl border border-slate-200">
                <p className="text-xs font-semibold text-emerald-700">03. Credit &amp; Withdraw</p>
                <h3 className="mt-2 font-display text-lg font-semibold text-[#0B192C]">
                  Ledger-Backed Wallet Payouts
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Winning scores credit your multi-currency wallet automatically on platform arcade challenges, with full payout tracking where regional rails are active.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Categories / Game Modes */}
        <section className="py-16 lg:py-20 bg-[#F8F9FA] border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
                  Challenge Modes &amp; Interactive Categories
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600">
                  Play built-in skill arcade games or sponsored playtest quests from verified brands.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('categories')}
                className="text-sm font-semibold text-[#0B192C] hover:text-emerald-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                Explore all modes <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {categories.slice(0, 8).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setFilterCat(cat.slug);
                    onNavigate('opportunities');
                  }}
                  className="text-left p-5 rounded-xl border border-slate-200 hover:border-slate-300 bg-white transition-colors"
                >
                  <h3 className="font-display text-base font-semibold text-[#0B192C]">{cat.name}</h3>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">{cat.description}</p>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Sponsor Benefits + Editorial Split */}
        <section className="py-16 lg:py-20 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-5">
                <div className="h-full min-h-[260px] rounded-xl overflow-hidden border border-slate-200">
                  <ResilientImage
                    src={EDU_GAME_WORD_ART}
                    alt="Academic Vocabulary & Spelling Lab educational game board with illustrated encyclopedia and letter tiles"
                    fallbackTitle="Academic Vocabulary & Spelling Lab Game"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <div className="lg:col-span-7 flex flex-col justify-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  For Educators, Publishers &amp; Brand Sponsors
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
                  Sponsor Educational Games &amp; Learning Challenges
                </h2>
                <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                  Launch prize-backed educational games, STEM quizzes, vocabulary labs, or learning playtests across selected countries. Prize pools stay protected in campaign escrow until wins are verified.
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-700">
                  <div className="p-4 bg-[#F8F9FA] rounded-lg border border-slate-200">
                    <p className="font-semibold text-[#0B192C]">Transparent Prize Math</p>
                    <p className="mt-1 text-xs text-slate-600">
                      Current platform commission is {settings.platformCommissionPct}% of the player prize pool, shown clearly before checkout.
                    </p>
                  </div>
                  <div className="p-4 bg-[#F8F9FA] rounded-lg border border-slate-200">
                    <p className="font-semibold text-[#0B192C]">Anti-Cheat &amp; Country Locks</p>
                    <p className="mt-1 text-xs text-slate-600">
                      One verified claim per player per educational game campaign, with regional targeting and audit trails.
                    </p>
                  </div>
                </div>

                <div className="mt-7">
                  <button
                    type="button"
                    onClick={() => onNavigate('for-businesses')}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg transition-colors"
                  >
                    Estimate Game Prize Pool <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Trust and Security Section */}
        <section className="py-16 lg:py-20 bg-[#F8F9FA] border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Fair Play &amp; Educational Integrity
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
                  Built Around an Auditable Financial Ledger
                </h2>
                <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                  EARNSPHERE separates sponsor prize escrow, player wallet liabilities, and platform revenue into distinct accounting buckets. Wallet credits always map to traceable verified educational completions.
                </p>

                <ul className="mt-6 space-y-3 text-sm text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <span>Server-enforced duplicate claim locks so each learning challenge can only be claimed fairly once.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Globe2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <span>Timestamped live exchange-rate conversions showing game rewards in your local currency.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Wallet className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <span>Idempotent payment verification and withdrawal risk checks to prevent duplicate payouts.</span>
                  </li>
                </ul>
              </div>

              <div className="lg:col-span-5">
                <div className="h-full min-h-[250px] rounded-xl overflow-hidden border border-slate-200">
                  <ResilientImage
                    src={EDU_GAME_LOGIC_ART}
                    alt="Number Sequence & Geometry Lock educational puzzle artwork with golden Fibonacci spiral and polyhedron dice"
                    fallbackTitle="Sequence Logic & Geometry Puzzle"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Preview */}
        <section className="py-16 lg:py-20 bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">
              Frequently Asked Questions
            </h2>
            <div className="mt-8 divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
              {FAQ_ITEMS.map((item, idx) => (
                <div key={item.q} className="p-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left font-medium text-[#0B192C]"
                  >
                    <span>{item.q}</span>
                    {openFaq === idx ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {openFaq === idx && (
                    <p className="mt-3 text-sm text-slate-600 leading-relaxed">{item.a}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'how-it-works') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-12">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Play-to-Earn Architecture</p>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-[#0B192C]">How EARNSPHERE Works</h1>
          <p className="mt-3 text-base text-slate-600 max-w-2xl">
            A transparent skill-gaming platform connecting players who beat verified mini-games with sponsors funding global prize pools.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#0B192C]">For Players</h2>
            <ol className="space-y-3 text-sm text-slate-600 list-decimal list-inside">
              <li>Create a free player account, pick your country &amp; currency, and verify your email.</li>
              <li>Browse active skill games—Speed Math, Memory Grid, Reflex Tap, Word Sprint, or Logic Lock.</li>
              <li>Launch the browser game arena and reach the required passing score before time expires.</li>
              <li>Claim your verified win to credit your multi-currency wallet ledger.</li>
              <li>Track scores, referral bonuses, and withdrawal requests from your Player Workspace.</li>
            </ol>
          </div>
          <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#0B192C]">For Game Sponsors</h2>
            <ol className="space-y-3 text-sm text-slate-600 list-decimal list-inside">
              <li>Register a sponsor/business account and submit organization verification details.</li>
              <li>Configure your game challenge title, reward per win, eligible countries, and total player slots.</li>
              <li>Inspect the exact prize pool allocation and transparent platform fee upfront.</li>
              <li>Pass moderation review and fund the escrow prize pool in Sandbox or verified checkout.</li>
              <li>Monitor verified player completions and release payouts cleanly from escrow.</li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'opportunities') {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#0B192C]">Browse &amp; Play Skill Games</h1>
            <p className="mt-2 text-sm text-slate-600">
              Try any challenge in free Practice Mode, or sign in as a Player to win and credit rewards into your wallet.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('register', { registerRole: 'member' })}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
          >
            Join as Player to Earn
          </button>
        </div>

        {practiceTask && (
          <GameTaskPlayer
            task={practiceTask}
            rewardDisplay={formatMoney(practiceTask.reward_minor, practiceTask.currency_code, bootstrap.currencies)}
            busy={false}
            practiceMode
            onPracticeSignUp={() => onNavigate('register', { registerRole: 'member' })}
            onCancel={() => setPracticeTask(null)}
            onSubmitWin={async () => {
              onNavigate('register', { registerRole: 'member' });
            }}
          />
        )}

        <div className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search games or challenges..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="">All game modes &amp; categories</option>
            {bootstrap.categories.map((c) => (
              <option key={c.slug} value={c.slug}>{c.name}</option>
            ))}
          </select>
          <select
            value={filterCountry}
            onChange={(e) => setFilterCountry(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="">All enabled countries</option>
            {bootstrap.countries.map((c) => (
              <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
            ))}
          </select>
        </div>

        {loadingTasks ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading active educational game challenges...</div>
        ) : tasks.length === 0 ? (
          <div className="bg-white p-10 rounded-xl border border-slate-200 text-center">
            <p className="font-medium text-slate-800">No matching educational games found</p>
            <p className="mt-1 text-sm text-slate-500">Try clearing filters or check back as sponsors launch new challenges.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {tasks.map((t) => {
              const art = getGameArtwork(t);
              return (
                <div key={t.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="aspect-[4/3] w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                      <ResilientImage
                        src={art.src}
                        alt={art.alt}
                        fallbackTitle={art.fallbackTitle}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>{art.subject}</span>
                        <span>
                          {t.category_slug === 'game-challenges'
                            ? 'Educational Game'
                            : t.isFeatured
                              ? 'Promoted Quest'
                              : 'Verified Challenge'}
                        </span>
                      </div>
                      <h3 className="mt-2 font-display text-base font-semibold text-[#0B192C] leading-snug">
                        {t.title}
                      </h3>
                      <p className="mt-2 text-xs text-slate-600 leading-relaxed line-clamp-3">{t.description}</p>
                      <p className="mt-3 text-xs text-slate-500">
                        Host: {t.business_name} · ~{t.estimated_minutes} min · {t.remaining_slots} of {t.total_slots} left
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Countries: {t.eligibleCountries.join(', ')}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">Win Reward</p>
                      <p className="font-mono text-base font-semibold text-emerald-700 tabular-nums">
                        {formatMoney(t.reward_minor, t.currency_code, bootstrap.currencies)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {t.category_slug === 'game-challenges' && (
                        <button
                          type="button"
                          onClick={() => setPracticeTask(t)}
                          className="px-3 py-2 text-xs font-medium text-[#0B192C] border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                        >
                          Practice
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate('login')}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap ${
                          t.category_slug === 'game-challenges'
                            ? 'text-white bg-emerald-700 hover:bg-emerald-800'
                            : 'text-[#0B192C] border border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {t.category_slug === 'game-challenges' ? 'Sign In to Play' : 'Sign In to Start'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (page === 'categories') {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold text-[#0B192C]">Game Modes &amp; Challenge Categories</h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600">
            EARNSPHERE features fair, skill-based mini-games alongside sponsored playtesting and interactive research quests.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {bootstrap.categories.map((c) => (
            <div key={c.id} className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#0B192C]">{c.name}</h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{c.description}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilterCat(c.slug);
                  onNavigate('opportunities');
                }}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                View active challenges <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'for-businesses') {
    const commPct = bootstrap.settings.platformCommissionPct;
    const rewardPool = calcRewardUsd * calcCompletions;
    const platformFee = rewardPool * (commPct / 100);
    const totalPayable = rewardPool + platformFee;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-6 space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Game Sponsors &amp; Studios</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#0B192C]">
              Sponsor Global Skill Challenges &amp; Playtest Quests
            </h1>
            <p className="text-base text-slate-600 leading-relaxed">
              Fund game prize pools in escrow, target eligible countries, and reward players cleanly for verified wins and playtest telemetry.
            </p>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('register', { registerRole: 'business' })}
                className="px-6 py-3 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg"
              >
                Register Sponsor Account
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white p-7 rounded-xl border border-slate-200 space-y-5">
            <h2 className="font-display text-lg font-bold text-[#0B192C]">
              Interactive Prize Pool Estimator
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Reward per verified win (USD)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step="0.5"
                  value={calcRewardUsd}
                  onChange={(e) => setCalcRewardUsd(Math.max(0.5, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Target winning slots
                </label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  value={calcCompletions}
                  onChange={(e) => setCalcCompletions(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Player prize allocation</span>
                <span className="font-mono font-medium tabular-nums">${rewardPool.toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Platform commission ({commPct}%)</span>
                <span className="font-mono font-medium tabular-nums">${platformFee.toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold text-[#0B192C]">
                <span>Total campaign funding</span>
                <span className="font-mono text-emerald-700 tabular-nums">${totalPayable.toFixed(2)} USD</span>
              </div>
            </div>
          </div>
        </div>

        {/* Subscription plans */}
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B192C]">Sponsor Subscription Plans</h2>
          <p className="mt-2 text-sm text-slate-600">Configurable by the platform owner. Players are never charged subscription fees.</p>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            {bootstrap.subscriptionPlans.map((plan) => (
              <div key={plan.id} className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0B192C]">{plan.name}</h3>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                    {formatMoney(plan.price_minor, plan.currency_code, bootstrap.currencies)}
                    <span className="text-xs font-sans font-normal text-slate-500"> / {plan.billing_period}</span>
                  </p>
                  <p className="mt-2 text-xs text-slate-600">Up to {plan.max_active_campaigns} concurrent games</p>
                  <ul className="mt-4 space-y-2 text-xs text-slate-600">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('register', { registerRole: 'business' })}
                  className="mt-6 w-full py-2.5 text-xs font-semibold text-[#0B192C] border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Select {plan.name}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (page === 'about') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-6">
        <h1 className="font-display text-3xl font-bold text-[#0B192C]">About EARNSPHERE</h1>
        <p className="text-base text-slate-600 leading-relaxed">
          EARNSPHERE is a global skill-gaming and rewards platform where players complete interactive challenges—Speed Math, Pattern Memory, Reflex Tap, Word Unscramble, and Sequence Logic—to earn verifiable ledger-backed payouts.
        </p>
        <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3 text-sm text-slate-600 leading-relaxed">
          <h2 className="font-display text-lg font-semibold text-[#0B192C]">Core Operating Principles</h2>
          <p>1. Zero player entry fees: Players never pay to register, practice, or compete in ordinary skill challenges.</p>
          <p>2. Skill over luck: Every game rewards measurable speed, memory, precision, or puzzle logic.</p>
          <p>3. Auditable accounting: Player balances are derived from verified ledger entries separated from platform revenue.</p>
          <p>4. Honest regional expansion: Display currencies use live exchange rates while payout rails unlock per country once verified.</p>
        </div>
      </div>
    );
  }

  if (page === 'faq') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <h1 className="font-display text-3xl font-bold text-[#0B192C]">Frequently Asked Questions</h1>
        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
          {FAQ_ITEMS.map((item, idx) => (
            <div key={item.q} className="p-6">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full flex items-center justify-between gap-4 text-left font-semibold text-[#0B192C]"
              >
                <span>{item.q}</span>
                {openFaq === idx ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
              </button>
              {openFaq === idx && <p className="mt-3 text-sm text-slate-600 leading-relaxed">{item.a}</p>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'contact') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0B192C]">Contact Us</h1>
          <p className="mt-2 text-sm text-slate-600">
            Have a question about game challenges, sponsorships, or payouts? Send an inquiry directly to our team.
          </p>
        </div>

        <form onSubmit={handleContactSubmit} className="bg-white p-7 rounded-xl border border-slate-200 space-y-4">
          {contactStatus && (
            <div className={`p-3 rounded-lg text-sm border ${contactStatus.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'}`}>
              {contactStatus.text}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
            <input
              type="text"
              required
              value={contactSubject}
              onChange={(e) => setContactSubject(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
            <textarea
              required
              rows={4}
              value={contactMsg}
              onChange={(e) => setContactMsg(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <button
            type="submit"
            disabled={submittingContact}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg disabled:opacity-50"
          >
            {submittingContact ? 'Sending...' : 'Send Message'}
          </button>
        </form>
      </div>
    );
  }

  if (page === 'help') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0B192C]">Help Centre</h1>
          <p className="mt-2 text-sm text-slate-600">Guides for players, game sponsors, and payout compliance.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-2">
            <Gamepad2 className="w-5 h-5 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Playing &amp; Qualifying</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Every skill game clearly displays its target score before you begin. Beat the target score to submit and earn your payout.
            </p>
          </div>
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-2">
            <Wallet className="w-5 h-5 text-[#0B192C]" />
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Wallet &amp; Local Currencies</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Display currencies convert using timestamped exchange rates. Payouts unlock per country once payment rails are configured.
            </p>
          </div>
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-2">
            <Building2 className="w-5 h-5 text-[#0B192C]" />
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Sponsor Campaigns &amp; Support</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Signed-in players and sponsors can open tracked support tickets directly from their dashboard for score or payout questions.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Legal & Compliance Pages
  const legalDocs: Record<string, { title: string; sections: Array<{ h: string; p: string }> }> = {
    terms: {
      title: 'Terms and Conditions',
      sections: [
        { h: '1. Platform Role', p: 'EARNSPHERE operates a skill-based gaming and rewards marketplace connecting independent players and verified campaign sponsors. Registration is free for players.' },
        { h: '2. Score Verification & Reward Crediting', p: 'Only verified passing scores or approved quest submissions release rewards from campaign escrow into player wallet balances.' },
        { h: '3. Sponsor Funding & Refunds', p: 'Sponsors fund prize pools plus disclosed platform commission in advance. Unused escrow on cancelled campaigns follows auditable refund rules.' },
        { h: '4. Fair Play & Anti-Abuse', p: 'Automated bots, duplicate claim attempts, referral abuse, or fraudulent activity lead to account review and suspension logged in the audit trail.' },
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      sections: [
        { h: '1. Data Collected', p: 'We collect account registration details (name, email, country, preferred currency), game telemetry scores, and payout verification records needed to run the platform.' },
        { h: '2. Data Isolation & Protection', p: 'Private player records, financial ledgers, and payout details are restricted to the account holder and authorized administrators/owners.' },
        { h: '3. Data Retention & Regional Compliance', p: 'Financial ledger records are retained in accordance with applicable accounting, tax, and anti-fraud obligations.' },
      ],
    },
    cookies: {
      title: 'Cookie Policy',
      sections: [
        { h: '1. Essential Session Security', p: 'EARNSPHERE keeps authentication tokens in client application memory and uses only minimal functional browser preferences where strictly necessary.' },
        { h: '2. No Third-Party Ad Trackers', p: 'We do not embed deceptive third-party advertising trackers or sell player telemetry.' },
      ],
    },
    'responsible-earning': {
      title: 'Fair Play & Responsible Earning Policy',
      sections: [
        { h: '1. Skill-Based Integrity', p: 'All EARNSPHERE games reward genuine cognitive skill, speed, accuracy, or playtest feedback—never chance-based betting or deceptive schemes.' },
        { h: '2. Withdrawal & Currency Transparency', p: 'Display currencies assist international clarity using timestamped exchange rates. Withdrawals process strictly through verified payout rails enabled for your country.' },
      ],
    },
  };

  const doc = legalDocs[page] || legalDocs.terms;
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-6">
      <h1 className="font-display text-3xl font-bold text-[#0B192C]">{doc.title}</h1>
      <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
        Compliance Notice: These policy templates establish structural fair-play and compliance controls inside EARNSPHERE. Before commercial launch in any jurisdiction, have qualified legal and payment professionals review localized terms.
      </div>
      <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-6">
        {doc.sections.map((s) => (
          <div key={s.h}>
            <h2 className="font-display text-base font-semibold text-[#0B192C]">{s.h}</h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{s.p}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
