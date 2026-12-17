import React, { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Trophy, Timer, CheckCircle2, AlertCircle, BookOpen } from 'lucide-react';
import { ResilientImage } from './BrandLogo.tsx';
import { getGameArtwork } from '../lib/gameMedia.ts';

export interface GameResultPayload {
  mode: 'math' | 'memory' | 'reflex' | 'word' | 'logic';
  passed: boolean;
  score: number;
  maxScore: number;
  elapsedMs: number;
  summary: string;
}

interface GameTaskPlayerProps {
  task: {
    id: string;
    title: string;
    description: string;
    instructions?: string;
    category_slug?: string;
    reward_minor: number;
    currency_code: string;
  };
  rewardDisplay: string;
  busy: boolean;
  practiceMode?: boolean;
  onPracticeSignUp?: () => void;
  onCancel: () => void;
  onSubmitWin: (result: GameResultPayload) => Promise<void>;
}

function detectGameMode(taskId: string, title: string): 'math' | 'memory' | 'reflex' | 'word' | 'logic' {
  const t = `${taskId} ${title}`.toLowerCase();
  if (t.includes('math') || t.includes('arithmetic') || t.includes('calculation') || taskId === 'task_demo_01') {
    return 'math';
  }
  if (t.includes('memory') || t.includes('pattern') || t.includes('coordinate') || taskId === 'task_demo_02') {
    return 'memory';
  }
  if (t.includes('word') || t.includes('vocab') || t.includes('spelling') || t.includes('unscramble') || taskId === 'task_demo_04') {
    return 'word';
  }
  if (t.includes('logic') || t.includes('sequence') || t.includes('lock') || taskId === 'task_demo_05') {
    return 'logic';
  }
  return 'reflex';
}

// ============================================================================
// 1. MENTAL MATH & ARITHMETIC MASTERY (6 rounds, 60s timer, >= 5/6 to pass)
// ============================================================================
interface MathQuestion {
  topic: string;
  prompt: string;
  answer: number;
  choices: number[];
  tip: string;
}

function generateMathQuestions(count = 6): MathQuestion[] {
  const builders: Array<() => { topic: string; prompt: string; answer: number; tip: string }> = [
    () => {
      const a = 14 + Math.floor(Math.random() * 42);
      const b = 12 + Math.floor(Math.random() * 35);
      return {
        topic: 'Mental Addition',
        prompt: `${a} + ${b} = ?`,
        answer: a + b,
        tip: `Add tens first (${Math.floor(a / 10) * 10 + Math.floor(b / 10) * 10}), then add the ones (${(a % 10) + (b % 10)}).`,
      };
    },
    () => {
      const a = 4 + Math.floor(Math.random() * 9);
      const b = 6 + Math.floor(Math.random() * 7);
      return {
        topic: 'Multiplication Mastery',
        prompt: `${a} × ${b} = ?`,
        answer: a * b,
        tip: `${a} groups of ${b} equals ${a * b}.`,
      };
    },
    () => {
      const divisor = 3 + Math.floor(Math.random() * 7);
      const quotient = 6 + Math.floor(Math.random() * 11);
      const dividend = divisor * quotient;
      return {
        topic: 'Inverse Division',
        prompt: `${dividend} ÷ ${divisor} = ?`,
        answer: quotient,
        tip: `Check with multiplication: ${divisor} × ${quotient} = ${dividend}.`,
      };
    },
    () => {
      const pairs = [
        { pct: 25, base: 40 },
        { pct: 25, base: 80 },
        { pct: 50, base: 64 },
        { pct: 20, base: 45 },
        { pct: 10, base: 130 },
        { pct: 25, base: 120 },
      ];
      const pick = pairs[Math.floor(Math.random() * pairs.length)];
      const ans = Math.round((pick.pct / 100) * pick.base);
      return {
        topic: 'Percentages',
        prompt: `${pick.pct}% of ${pick.base} = ?`,
        answer: ans,
        tip: `${pick.pct}% of ${pick.base} = (${pick.pct}/100) × ${pick.base} = ${ans}.`,
      };
    },
    () => {
      const a = 50 + Math.floor(Math.random() * 45);
      const b = 13 + Math.floor(Math.random() * 24);
      return {
        topic: 'Mental Subtraction',
        prompt: `${a} − ${b} = ?`,
        answer: a - b,
        tip: `Subtract ${Math.floor(b / 10) * 10} first (${a - Math.floor(b / 10) * 10}), then subtract ${b % 10}.`,
      };
    },
    () => {
      const n = 4 + Math.floor(Math.random() * 8);
      return {
        topic: 'Square Numbers',
        prompt: `${n}² = ?`,
        answer: n * n,
        tip: `Squaring a number multiplies it by itself: ${n} × ${n} = ${n * n}.`,
      };
    },
  ];

  const qs: MathQuestion[] = [];
  for (let i = 0; i < count; i++) {
    const item = builders[i % builders.length]();
    const choiceSet = new Set<number>([item.answer]);
    while (choiceSet.size < 4) {
      const delta = (Math.floor(Math.random() * 8) + 1) * (Math.random() > 0.5 ? 1 : -1);
      choiceSet.add(Math.max(1, item.answer + delta));
    }
    qs.push({
      ...item,
      choices: Array.from(choiceSet).sort(() => Math.random() - 0.5),
    });
  }
  return qs;
}

function SpeedMathGame({ onComplete }: { onComplete: (res: GameResultPayload) => void }) {
  const TOTAL = 6;
  const PASS_SCORE = 5;
  const [phase, setPhase] = useState<'ready' | 'playing'>('ready');
  const [questions, setQuestions] = useState<MathQuestion[]>(() => generateMathQuestions(TOTAL));
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [feedbackNote, setFeedbackNote] = useState<{ ok: boolean; text: string } | null>(null);
  const startTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onComplete({
            mode: 'math',
            passed: score >= PASS_SCORE,
            score,
            maxScore: TOTAL,
            elapsedMs: Date.now() - startTimeRef.current,
            summary: `Mental Math Mastery timed out: ${score}/${TOTAL} solved accurately`,
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, score, onComplete]);

  const start = () => {
    setQuestions(generateMathQuestions(TOTAL));
    setIdx(0);
    setScore(0);
    setSecondsLeft(60);
    setFeedbackNote(null);
    startTimeRef.current = Date.now();
    setPhase('playing');
  };

  const handleChoice = (val: number) => {
    if (phase !== 'playing') return;
    const current = questions[idx];
    const isRight = val === current.answer;
    const nextScore = isRight ? score + 1 : score;
    setScore(nextScore);
    setFeedbackNote({
      ok: isRight,
      text: `${isRight ? 'Correct' : `Answer: ${current.answer}`} · ${current.tip}`,
    });

    if (idx + 1 >= TOTAL) {
      onComplete({
        mode: 'math',
        passed: nextScore >= PASS_SCORE,
        score: nextScore,
        maxScore: TOTAL,
        elapsedMs: Date.now() - startTimeRef.current,
        summary: `Mental Math Mastery completed: ${nextScore}/${TOTAL} correct in ${Math.round((Date.now() - startTimeRef.current) / 1000)}s`,
      });
    } else {
      setIdx(idx + 1);
    }
  };

  if (phase === 'ready') {
    return (
      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-4">
        <p className="text-sm font-semibold text-[#0B192C]">Mental Math &amp; Arithmetic Mastery (6 Rounds · 60 Seconds)</p>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Practice addition, multiplication, inverse division, percentages, and square numbers. Solve at least 5/6 before time runs out.
        </p>
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Play className="w-4 h-4" /> Start Game
        </button>
      </div>
    );
  }

  const q = questions[idx];
  return (
    <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-5">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600">
        <span>Round {idx + 1} / {TOTAL} · {q.topic}</span>
        <span>Score: <strong className="text-emerald-700">{score}</strong></span>
        <span className="inline-flex items-center gap-1 text-[#0B192C] font-semibold">
          <Timer className="w-3.5 h-3.5" /> {secondsLeft}s
        </span>
      </div>

      <div className="py-6 px-4 rounded-xl bg-white border border-slate-200 text-center">
        <p className="font-mono text-3xl sm:text-4xl font-bold text-[#0B192C] tabular-nums">{q.prompt}</p>
        {feedbackNote && (
          <p className={`mt-3 text-xs font-medium inline-flex items-center gap-1.5 ${feedbackNote.ok ? 'text-emerald-700' : 'text-amber-800'}`}>
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{feedbackNote.text}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {q.choices.map((ch) => (
          <button
            key={ch}
            type="button"
            onClick={() => handleChoice(ch)}
            className="min-h-[48px] py-3.5 px-4 font-mono text-lg font-bold text-[#0B192C] bg-white border border-slate-300 hover:border-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors tabular-nums"
          >
            {ch}
          </button>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 2. SPATIAL MEMORY & COORDINATE GRID (3 levels: A1–C3 row-column recall)
// ============================================================================
const COORD_LABELS = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'];

function PatternMemoryGame({ onComplete }: { onComplete: (res: GameResultPayload) => void }) {
  const LEVELS = [3, 4, 5];
  const [phase, setPhase] = useState<'ready' | 'showing' | 'input'>('ready');
  const [levelIdx, setLevelIdx] = useState(0);
  const [sequence, setSequence] = useState<number[]>([]);
  const [activeTile, setActiveTile] = useState<number | null>(null);
  const [userStep, setUserStep] = useState(0);
  const startTimeRef = useRef<number>(Date.now());
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const playSequence = (seq: number[]) => {
    clearTimers();
    setPhase('showing');
    setUserStep(0);
    seq.forEach((tile, i) => {
      const tOn = window.setTimeout(() => setActiveTile(tile), i * 580 + 250);
      const tOff = window.setTimeout(() => setActiveTile(null), i * 580 + 640);
      timersRef.current.push(tOn, tOff);
    });
    const tDone = window.setTimeout(() => {
      setActiveTile(null);
      setPhase('input');
    }, seq.length * 580 + 360);
    timersRef.current.push(tDone);
  };

  const launchLevel = (lvlIndex: number) => {
    const seq = Array.from({ length: LEVELS[lvlIndex] }, () => Math.floor(Math.random() * 9));
    setLevelIdx(lvlIndex);
    setSequence(seq);
    playSequence(seq);
  };

  const start = () => {
    startTimeRef.current = Date.now();
    launchLevel(0);
  };

  const handleTileTap = (tileIdx: number) => {
    if (phase !== 'input') return;
    setActiveTile(tileIdx);
    window.setTimeout(() => setActiveTile(null), 180);

    const expected = sequence[userStep];
    if (tileIdx !== expected) {
      clearTimers();
      onComplete({
        mode: 'memory',
        passed: false,
        score: levelIdx,
        maxScore: LEVELS.length,
        elapsedMs: Date.now() - startTimeRef.current,
        summary: `Spatial Memory Grid stopped at Level ${levelIdx + 1}: cleared ${levelIdx}/${LEVELS.length} coordinate levels`,
      });
      return;
    }

    const nextStep = userStep + 1;
    if (nextStep >= sequence.length) {
      if (levelIdx + 1 >= LEVELS.length) {
        clearTimers();
        onComplete({
          mode: 'memory',
          passed: true,
          score: LEVELS.length,
          maxScore: LEVELS.length,
          elapsedMs: Date.now() - startTimeRef.current,
          summary: `Spatial Memory Grid passed all ${LEVELS.length}/${LEVELS.length} coordinate levels in ${Math.round((Date.now() - startTimeRef.current) / 1000)}s`,
        });
      } else {
        const nextLvl = levelIdx + 1;
        const t = window.setTimeout(() => launchLevel(nextLvl), 450);
        timersRef.current.push(t);
      }
    } else {
      setUserStep(nextStep);
    }
  };

  if (phase === 'ready') {
    return (
      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-4">
        <p className="text-sm font-semibold text-[#0B192C]">Spatial Memory &amp; Coordinate Grid (3 Levels)</p>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Strengthen working memory and grid-coordinate recall (A1–C3). Watch the sequence light up, then repeat every coordinate in exact order.
        </p>
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Play className="w-4 h-4" /> Start Game
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-5">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600">
        <span>Level {levelIdx + 1} / {LEVELS.length} ({LEVELS[levelIdx]} coordinates)</span>
        <span className="font-semibold text-[#0B192C]">
          {phase === 'showing' ? 'Memorize the grid coordinates...' : `Repeat order (${userStep}/${sequence.length})`}
        </span>
      </div>

      <div className="max-w-[280px] mx-auto grid grid-cols-3 gap-3">
        {COORD_LABELS.map((coord, i) => {
          const isLit = activeTile === i;
          return (
            <button
              key={coord}
              type="button"
              disabled={phase !== 'input'}
              onClick={() => handleTileTap(i)}
              aria-label={`Coordinate ${coord}`}
              className={`h-20 rounded-xl border font-mono text-sm font-bold transition-colors ${
                isLit
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-white border-slate-300 text-slate-600 hover:border-slate-400 active:bg-emerald-100'
              }`}
            >
              {coord}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 3. STEM & WORLD KNOWLEDGE ARENA (8 timed rapid-fire rounds, >= 6/8 to pass)
// ============================================================================
interface StemRound {
  subject: string;
  question: string;
  answer: string;
  options: string[];
  fact: string;
}

const STEM_BANK: Array<{ subject: string; question: string; answer: string; distractors: string[]; fact: string }> = [
  {
    subject: 'Chemistry',
    question: 'Tap the chemical symbol for Gold:',
    answer: 'Au',
    distractors: ['Ag', 'Fe', 'Cu'],
    fact: 'Au comes from the Latin word "aurum" meaning shining dawn.',
  },
  {
    subject: 'Astronomy',
    question: 'Tap the largest planet in our Solar System:',
    answer: 'Jupiter',
    distractors: ['Saturn', 'Neptune', 'Mars'],
    fact: 'Jupiter has more than twice the mass of all other planets combined.',
  },
  {
    subject: 'Mathematics',
    question: 'Tap the Prime Number:',
    answer: '17',
    distractors: ['15', '21', '27'],
    fact: '17 is only divisible evenly by 1 and itself.',
  },
  {
    subject: 'Geography',
    question: 'Tap the capital city of Japan:',
    answer: 'Tokyo',
    distractors: ['Osaka', 'Seoul', 'Kyoto'],
    fact: 'Tokyo became Japan’s capital in 1868 (formerly Edo).',
  },
  {
    subject: 'Biology',
    question: 'Tap the gas plants absorb for photosynthesis:',
    answer: 'CO₂',
    distractors: ['N₂', 'He', 'Ne'],
    fact: 'Plants convert carbon dioxide (CO₂) and water into glucose and oxygen using sunlight.',
  },
  {
    subject: 'Geometry',
    question: 'Tap the sum of interior angles in any triangle:',
    answer: '180°',
    distractors: ['90°', '270°', '360°'],
    fact: 'In Euclidean geometry, a triangle’s three interior angles always add to 180°.',
  },
  {
    subject: 'Physics',
    question: 'Tap the SI unit for electrical current:',
    answer: 'Ampere',
    distractors: ['Volt', 'Ohm', 'Watt'],
    fact: 'Named after André-Marie Ampère, one Ampere equals 1 coulomb per second.',
  },
  {
    subject: 'World Geography',
    question: 'Tap the continent home to Kenya, Ghana & Nigeria:',
    answer: 'Africa',
    distractors: ['Asia', 'Europe', 'South America'],
    fact: 'Africa has 54 sovereign nations across five geographic regions.',
  },
  {
    subject: 'Computer Science',
    question: 'Tap the number of bits in 1 Byte:',
    answer: '8 bits',
    distractors: ['4 bits', '16 bits', '10 bits'],
    fact: 'One 8-bit byte can represent 256 distinct binary values (0–255).',
  },
  {
    subject: 'Earth Science',
    question: 'Tap the boiling point of pure water at sea level:',
    answer: '100°C',
    distractors: ['50°C', '80°C', '212°C'],
    fact: 'At 1 atmosphere of pressure, pure water boils at 100°C (or 212°F).',
  },
];

function buildStemRounds(count = 8): StemRound[] {
  return [...STEM_BANK]
    .sort(() => Math.random() - 0.5)
    .slice(0, count)
    .map((item) => ({
      subject: item.subject,
      question: item.question,
      answer: item.answer,
      options: [item.answer, ...item.distractors].sort(() => Math.random() - 0.5),
      fact: item.fact,
    }));
}

function ReflexTargetGame({ onComplete }: { onComplete: (res: GameResultPayload) => void }) {
  const TOTAL_ROUNDS = 8;
  const PASS_HITS = 6;
  const [phase, setPhase] = useState<'ready' | 'playing'>('ready');
  const [rounds, setRounds] = useState<StemRound[]>(() => buildStemRounds(TOTAL_ROUNDS));
  const [roundIdx, setRoundIdx] = useState(0);
  const [hits, setHits] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(64);
  const [learningNote, setLearningNote] = useState<{ ok: boolean; text: string } | null>(null);
  const startTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          onComplete({
            mode: 'reflex',
            passed: hits >= PASS_HITS,
            score: hits,
            maxScore: TOTAL_ROUNDS,
            elapsedMs: Date.now() - startTimeRef.current,
            summary: `STEM & World Knowledge Arena timed out: ${hits}/${TOTAL_ROUNDS} accurate`,
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, hits, onComplete]);

  const start = () => {
    setRounds(buildStemRounds(TOTAL_ROUNDS));
    setRoundIdx(0);
    setHits(0);
    setSecondsLeft(64);
    setLearningNote(null);
    startTimeRef.current = Date.now();
    setPhase('playing');
  };

  const handleOption = (choice: string) => {
    if (phase !== 'playing') return;
    const current = rounds[roundIdx];
    const isRight = choice === current.answer;
    const nextHits = isRight ? hits + 1 : hits;
    setHits(nextHits);
    setLearningNote({
      ok: isRight,
      text: `${isRight ? 'Correct' : `Answer: ${current.answer}`} · ${current.fact}`,
    });

    if (roundIdx + 1 >= TOTAL_ROUNDS) {
      onComplete({
        mode: 'reflex',
        passed: nextHits >= PASS_HITS,
        score: nextHits,
        maxScore: TOTAL_ROUNDS,
        elapsedMs: Date.now() - startTimeRef.current,
        summary: `STEM & World Knowledge Arena finished: ${nextHits}/${TOTAL_ROUNDS} accurate answers in ${Math.round((Date.now() - startTimeRef.current) / 1000)}s`,
      });
    } else {
      setRoundIdx(roundIdx + 1);
    }
  };

  if (phase === 'ready') {
    return (
      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-4">
        <p className="text-sm font-semibold text-[#0B192C]">STEM &amp; World Knowledge Arena (8 Rapid Rounds)</p>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Identify Chemistry, Physics, Astronomy, Geography, and Math facts against a 64-second clock. Reach 6/8 correct answers to win.
        </p>
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Play className="w-4 h-4" /> Start Game
        </button>
      </div>
    );
  }

  const current = rounds[roundIdx];
  return (
    <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600">
        <span>Round {roundIdx + 1} / {TOTAL_ROUNDS} · {current.subject}</span>
        <span>Score: <strong className="text-emerald-700">{hits}</strong> (Goal {PASS_HITS})</span>
        <span className="inline-flex items-center gap-1 text-[#0B192C] font-semibold">
          <Timer className="w-3.5 h-3.5" /> {secondsLeft}s
        </span>
      </div>

      <div className="p-5 rounded-xl bg-white border border-slate-200 text-center space-y-2">
        <p className="font-display text-lg sm:text-xl font-bold text-[#0B192C]">{current.question}</p>
        {learningNote && (
          <p className={`text-xs font-medium inline-flex items-center gap-1.5 ${learningNote.ok ? 'text-emerald-700' : 'text-amber-800'}`}>
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{learningNote.text}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {current.options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => handleOption(opt)}
            className="min-h-[52px] py-3.5 px-4 rounded-xl bg-white border border-slate-300 hover:border-emerald-600 hover:bg-emerald-50 text-sm font-semibold text-[#0B192C] transition-colors"
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 4. ACADEMIC VOCABULARY & SPELLING LAB (5 words, 75s timer, >= 4/5 to pass)
// ============================================================================
const WORD_BANK = [
  { word: 'GRAVITY', subject: 'Physics', hint: 'Natural force keeping planets in orbit around the sun' },
  { word: 'NEURON', subject: 'Biology', hint: 'Specialized nerve cell that transmits electrical signals' },
  { word: 'ALGEBRA', subject: 'Mathematics', hint: 'Branch of math using letters and symbols to solve equations' },
  { word: 'OXYGEN', subject: 'Chemistry', hint: 'Essential atmospheric element humans breathe (O₂)' },
  { word: 'THEOREM', subject: 'Geometry', hint: 'Mathematical statement proven using logic and axioms' },
  { word: 'ORBIT', subject: 'Astronomy', hint: 'Curved path of a moon or planet around a larger body' },
  { word: 'SYNTAX', subject: 'Computing & Grammar', hint: 'Rules governing word order or valid code structure' },
  { word: 'PRISM', subject: 'Optics', hint: 'Glass block that splits white light into a rainbow spectrum' },
  { word: 'RATIO', subject: 'Mathematics', hint: 'Quantitative comparison showing how much of one value per another' },
  { word: 'PHOTON', subject: 'Physics', hint: 'Elementary particle carrying light and electromagnetic energy' },
];

function scrambleWord(w: string): string {
  const letters = w.split('');
  for (let attempt = 0; attempt < 6; attempt++) {
    letters.sort(() => Math.random() - 0.5);
    if (letters.join('') !== w) return letters.join('');
  }
  return letters.reverse().join('');
}

function pickWordSet(count = 5) {
  return [...WORD_BANK]
    .sort(() => Math.random() - 0.5)
    .slice(0, count)
    .map((item) => ({ ...item, scrambled: scrambleWord(item.word) }));
}

function WordUnscrambleGame({ onComplete }: { onComplete: (res: GameResultPayload) => void }) {
  const TOTAL = 5;
  const PASS_SCORE = 4;
  const [phase, setPhase] = useState<'ready' | 'playing'>('ready');
  const [items, setItems] = useState(() => pickWordSet(TOTAL));
  const [idx, setIdx] = useState(0);
  const [guess, setGuess] = useState('');
  const [score, setScore] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(75);
  const [statusMsg, setStatusMsg] = useState('');
  const startTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onComplete({
            mode: 'word',
            passed: score >= PASS_SCORE,
            score,
            maxScore: TOTAL,
            elapsedMs: Date.now() - startTimeRef.current,
            summary: `Vocabulary & Spelling Lab timed out: ${score}/${TOTAL} solved`,
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, score, onComplete]);

  const start = () => {
    setItems(pickWordSet(TOTAL));
    setIdx(0);
    setGuess('');
    setScore(0);
    setSecondsLeft(75);
    setStatusMsg('');
    startTimeRef.current = Date.now();
    setPhase('playing');
  };

  const advance = (wasCorrect: boolean) => {
    const nextScore = wasCorrect ? score + 1 : score;
    setScore(nextScore);
    setGuess('');
    setStatusMsg(wasCorrect ? `Solved: ${items[idx].word}` : `Skipped (correct spelling: ${items[idx].word})`);
    if (idx + 1 >= TOTAL) {
      onComplete({
        mode: 'word',
        passed: nextScore >= PASS_SCORE,
        score: nextScore,
        maxScore: TOTAL,
        elapsedMs: Date.now() - startTimeRef.current,
        summary: `Vocabulary & Spelling Lab finished: ${nextScore}/${TOTAL} terms solved in ${Math.round((Date.now() - startTimeRef.current) / 1000)}s`,
      });
    } else {
      setIdx(idx + 1);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (guess.trim().toUpperCase() === items[idx].word) {
      advance(true);
    } else {
      setStatusMsg('Not quite — check the subject definition clue or try again.');
    }
  };

  if (phase === 'ready') {
    return (
      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-4">
        <p className="text-sm font-semibold text-[#0B192C]">Academic Vocabulary &amp; Spelling Lab (5 Terms · 75 Seconds)</p>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Use real science, math, and literacy definitions to unscramble academic terms. Solve at least 4 out of 5 words to win.
        </p>
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Play className="w-4 h-4" /> Start Game
        </button>
      </div>
    );
  }

  const current = items[idx];
  return (
    <form onSubmit={handleSubmit} className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600">
        <span>Term {idx + 1} / {TOTAL} · {current.subject}</span>
        <span>Solved: <strong className="text-emerald-700">{score}</strong></span>
        <span className="inline-flex items-center gap-1 text-[#0B192C] font-semibold">
          <Timer className="w-3.5 h-3.5" /> {secondsLeft}s
        </span>
      </div>

      <div className="py-5 px-4 rounded-xl bg-white border border-slate-200 text-center space-y-2.5">
        <p className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.25em] text-[#0B192C]">{current.scrambled}</p>
        <p className="text-xs text-slate-600">Clue: {current.hint}</p>
        {statusMsg && <p className="text-xs font-medium text-emerald-700">{statusMsg}</p>}
      </div>

      <div className="flex flex-wrap justify-center gap-1.5">
        {current.scrambled.split('').map((ch, letterIdx) => (
          <button
            key={`${ch}-${letterIdx}`}
            type="button"
            onClick={() => setGuess((prev) => prev + ch)}
            className="w-9 h-9 font-mono text-sm font-bold text-[#0B192C] bg-white border border-slate-300 hover:border-emerald-600 rounded-lg"
          >
            {ch}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={guess}
          onChange={(e) => setGuess(e.target.value.toUpperCase())}
          placeholder="Type or tap letters..."
          className="flex-1 px-3 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg bg-white"
        />
        <button type="submit" className="px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
          Check
        </button>
        <button type="button" onClick={() => setGuess('')} className="px-3 py-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg">
          Clear
        </button>
        <button type="button" onClick={() => advance(false)} className="px-3 py-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg">
          Skip
        </button>
      </div>
    </form>
  );
}

// ============================================================================
// 5. NUMBER SEQUENCE & LOGIC LAB (5 math pattern puzzles, >= 4/5 to pass)
// ============================================================================
interface LogicPuzzle {
  concept: string;
  seq: string;
  answer: number;
  choices: number[];
  rule: string;
}

function generateLogicPuzzles(count = 5): LogicPuzzle[] {
  const generators: Array<() => { concept: string; seq: string; answer: number; rule: string }> = [
    () => {
      const start = 2 + Math.floor(Math.random() * 8);
      const step = 3 + Math.floor(Math.random() * 7);
      const nums = [start, start + step, start + step * 2, start + step * 3];
      return {
        concept: 'Arithmetic Progression',
        seq: `${nums.join(' · ')} · ?`,
        answer: start + step * 4,
        rule: `Add +${step} at every step.`,
      };
    },
    () => {
      const start = 2 + Math.floor(Math.random() * 4);
      const nums = [start, start * 2, start * 4, start * 8];
      return {
        concept: 'Geometric Doubling',
        seq: `${nums.join(' · ')} · ?`,
        answer: start * 16,
        rule: 'Multiply the previous number by 2.',
      };
    },
    () => {
      const base = 1 + Math.floor(Math.random() * 5);
      const nums = [base, base + 2, base + 5, base + 9];
      return {
        concept: 'Growing Differences',
        seq: `${nums.join(' · ')} · ?`,
        answer: base + 14,
        rule: 'Differences increase by +1 each step (+2, +3, +4, +5).',
      };
    },
    () => {
      const offset = Math.floor(Math.random() * 4);
      const nums = [1, 4, 9, 16].map((n) => n + offset);
      return {
        concept: 'Square Number Series',
        seq: `${nums.join(' · ')} · ?`,
        answer: 25 + offset,
        rule: offset === 0 ? 'Consecutive squares: 1², 2², 3², 4², 5².' : `Consecutive squares (n²) plus ${offset}.`,
      };
    },
    () => {
      const a = 1 + Math.floor(Math.random() * 3);
      const b = a + 1 + Math.floor(Math.random() * 2);
      const c = a + b;
      const d = b + c;
      return {
        concept: 'Fibonacci-Style Sum',
        seq: `${a} · ${b} · ${c} · ${d} · ?`,
        answer: c + d,
        rule: 'Each term equals the sum of the two numbers before it.',
      };
    },
  ];

  return generators.slice(0, count).map((gen) => {
    const item = gen();
    const s = new Set<number>([item.answer]);
    while (s.size < 4) {
      const offset = (Math.floor(Math.random() * 6) + 1) * (Math.random() > 0.5 ? 1 : -1);
      s.add(Math.max(1, item.answer + offset));
    }
    return { ...item, choices: Array.from(s).sort(() => Math.random() - 0.5) };
  });
}

function SequenceLogicGame({ onComplete }: { onComplete: (res: GameResultPayload) => void }) {
  const TOTAL = 5;
  const PASS_SCORE = 4;
  const [phase, setPhase] = useState<'ready' | 'playing'>('ready');
  const [puzzles, setPuzzles] = useState<LogicPuzzle[]>(() => generateLogicPuzzles(TOTAL));
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [ruleNote, setRuleNote] = useState<{ ok: boolean; text: string } | null>(null);
  const startTimeRef = useRef<number>(Date.now());

  const start = () => {
    setPuzzles(generateLogicPuzzles(TOTAL));
    setIdx(0);
    setScore(0);
    setRuleNote(null);
    startTimeRef.current = Date.now();
    setPhase('playing');
  };

  const handlePick = (val: number) => {
    const current = puzzles[idx];
    const isRight = val === current.answer;
    const nextScore = isRight ? score + 1 : score;
    setScore(nextScore);
    setRuleNote({
      ok: isRight,
      text: `${isRight ? 'Solved' : `Answer: ${current.answer}`} · ${current.rule}`,
    });

    if (idx + 1 >= TOTAL) {
      onComplete({
        mode: 'logic',
        passed: nextScore >= PASS_SCORE,
        score: nextScore,
        maxScore: TOTAL,
        elapsedMs: Date.now() - startTimeRef.current,
        summary: `Sequence Logic Lab finished: ${nextScore}/${TOTAL} patterns solved in ${Math.round((Date.now() - startTimeRef.current) / 1000)}s`,
      });
    } else {
      setIdx(idx + 1);
    }
  };

  if (phase === 'ready') {
    return (
      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-4">
        <p className="text-sm font-semibold text-[#0B192C]">Number Sequence &amp; Logic Lab (5 Stages)</p>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Discover arithmetic, geometric, square, and Fibonacci progression rules. Solve at least 4/5 stages to win.
        </p>
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Play className="w-4 h-4" /> Start Game
        </button>
      </div>
    );
  }

  const p = puzzles[idx];
  return (
    <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-5">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600">
        <span>Stage {idx + 1} / {TOTAL} · {p.concept}</span>
        <span>Score: <strong className="text-emerald-700">{score}</strong></span>
        <span>Goal: {PASS_SCORE}/{TOTAL}</span>
      </div>
      <div className="py-6 px-4 rounded-xl bg-white border border-slate-200 text-center">
        <p className="font-mono text-2xl sm:text-3xl font-bold text-[#0B192C] tabular-nums">{p.seq}</p>
        {ruleNote && (
          <p className={`mt-3 text-xs font-medium inline-flex items-center gap-1.5 ${ruleNote.ok ? 'text-emerald-700' : 'text-amber-800'}`}>
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{ruleNote.text}</span>
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {p.choices.map((ch) => (
          <button
            key={ch}
            type="button"
            onClick={() => handlePick(ch)}
            className="min-h-[48px] py-3.5 px-4 font-mono text-lg font-bold text-[#0B192C] bg-white border border-slate-300 hover:border-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors tabular-nums"
          >
            {ch}
          </button>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// MAIN EDUCATIONAL GAME PLAYER WRAPPER
// ============================================================================
export function GameTaskPlayer({
  task,
  rewardDisplay,
  busy,
  practiceMode = false,
  onPracticeSignUp,
  onCancel,
  onSubmitWin,
}: GameTaskPlayerProps) {
  const mode = detectGameMode(task.id, task.title);
  const artwork = getGameArtwork(task);
  const [result, setResult] = useState<GameResultPayload | null>(null);
  const [runKey, setRunKey] = useState(0);

  const resetGame = () => {
    setResult(null);
    setRunKey((k) => k + 1);
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-4">
          <div className="w-24 h-18 rounded-lg overflow-hidden border border-slate-200 shrink-0 hidden sm:block">
            <ResilientImage
              src={artwork.src}
              alt={artwork.alt}
              fallbackTitle={artwork.fallbackTitle}
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-700">
              {practiceMode ? 'Free Educational Practice Round' : 'Verified Educational Challenge'} · {artwork.subject}
            </p>
            <h3 className="font-display text-lg font-bold text-[#0B192C] mt-0.5">{task.title}</h3>
            <p className="text-xs text-slate-600 mt-1">{task.description}</p>
          </div>
        </div>
        <div className="text-left sm:text-right shrink-0">
          <p className="font-mono text-base font-bold text-emerald-700 tabular-nums">{rewardDisplay}</p>
          <p className="text-[11px] text-slate-500">Challenge win payout</p>
        </div>
      </div>

      {!result ? (
        <div key={runKey}>
          {mode === 'math' && <SpeedMathGame onComplete={setResult} />}
          {mode === 'memory' && <PatternMemoryGame onComplete={setResult} />}
          {mode === 'word' && <WordUnscrambleGame onComplete={setResult} />}
          {mode === 'logic' && <SequenceLogicGame onComplete={setResult} />}
          {mode === 'reflex' && <ReflexTargetGame onComplete={setResult} />}
        </div>
      ) : result.passed ? (
        <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 space-y-4">
          <div className="flex items-start gap-3">
            <Trophy className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-display text-base font-bold text-emerald-950">Educational Challenge Mastered!</h4>
              <p className="text-xs text-emerald-900 mt-1">{result.summary}</p>
              <p className="font-mono text-xs text-emerald-800 mt-1 tabular-nums">
                Score: {result.score}/{result.maxScore} · Completion Time: {(result.elapsedMs / 1000).toFixed(1)}s
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {practiceMode ? (
              <button
                type="button"
                onClick={onPracticeSignUp}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <CheckCircle2 className="w-4 h-4" />
                Join Free to Play &amp; Earn {rewardDisplay}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onSubmitWin(result)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {busy ? 'Recording Reward...' : `Claim ${rewardDisplay} & Credit Wallet`}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={resetGame}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Play Again
            </button>
          </div>
        </div>
      ) : (
        <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-display text-base font-bold text-amber-950">Keep Practicing — Almost There</h4>
              <p className="text-xs text-amber-900 mt-1">{result.summary}. Play another round to reach the passing target.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetGame}
            className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Play Again
          </button>
        </div>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
        <span>
          {practiceMode
            ? 'Practice rounds demonstrate gameplay—sign in as a Player to earn verified rewards.'
            : 'Beat the target score to record verified learning telemetry.'}
        </span>
        <button type="button" onClick={onCancel} className="text-slate-600 hover:text-[#0B192C] font-medium">
          Close Game
        </button>
      </div>
    </div>
  );
}
