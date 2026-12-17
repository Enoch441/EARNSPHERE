import React, { useState } from 'react';

export function BrandLogo({
  light = false,
  onClick,
}: {
  light?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-md"
    >
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle
          cx="16"
          cy="16"
          r="13"
          stroke={light ? '#FFFFFF' : '#0B192C'}
          strokeWidth="2"
        />
        <ellipse
          cx="16"
          cy="16"
          rx="6.5"
          ry="13"
          stroke={light ? '#CBD5E1' : '#334155'}
          strokeWidth="1.5"
        />
        <path
          d="M4 16H28"
          stroke={light ? '#CBD5E1' : '#334155'}
          strokeWidth="1.5"
        />
        <circle cx="22.5" cy="10.5" r="3" fill="#059669" />
      </svg>
      <span
        className={`font-display text-lg font-bold tracking-tight whitespace-nowrap ${
          light ? 'text-white' : 'text-[#0B192C]'
        }`}
      >
        EARNSPHERE
      </span>
    </button>
  );
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`bg-gradient-to-br from-[#0B192C] via-[#13294B] to-[#047857] flex items-center justify-center p-8 text-white ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="text-center max-w-xs">
          <p className="text-sm font-medium tracking-wide text-emerald-300">EARNSPHERE</p>
          <p className="mt-1 text-base font-semibold text-white">{fallbackTitle}</p>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
