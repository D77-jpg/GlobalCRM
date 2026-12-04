import * as React from 'react';
import { cn } from '@/lib/utils';

interface GlobalCrmLogoProps {
  className?: string;
  /** Framed icon badge style matching the GlobalCRM Brand Identity sheet */
  framed?: 'light' | 'dark' | 'none';
}

export function GlobalCrmLogo({ className, framed = 'light' }: GlobalCrmLogoProps): React.JSX.Element {
  if (framed === 'none') {
    return (
      <svg viewBox="0 0 112 104" fill="none" className={cn('h-7 w-7 shrink-0', className)} aria-hidden>
        <line x1="18" y1="30" x2="10" y2="24" stroke="#6B5BFF" strokeWidth="5.5" strokeLinecap="round" />
        <line x1="28" y1="21" x2="22" y2="12" stroke="#6B5BFF" strokeWidth="5.5" strokeLinecap="round" />
        <line x1="40" y1="18" x2="39" y2="8" stroke="#6B5BFF" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="80" cy="43" r="23" fill="#FF8A6B" />
        <rect x="76.5" y="35" width="4.8" height="11" rx="2.4" fill="#FFFFFF" />
        <rect x="86.5" y="35" width="4.8" height="11" rx="2.4" fill="#FFFFFF" />
        <path d="M49 28C68 28 81 42 83 62C85 82 70 97 47 97H27C14 97 8.5 89 11 76L15 53C19 37 32 28 49 28Z" fill="#6B5BFF" />
        <ellipse cx="45" cy="61" rx="7.5" ry="11.2" fill="#FFFFFF" />
        <ellipse cx="64.5" cy="61" rx="7.5" ry="11.2" fill="#FFFFFF" />
        <ellipse cx="48.5" cy="62.5" rx="3.4" ry="5" fill="#1F1738" />
        <ellipse cx="68" cy="62.5" rx="3.4" ry="5" fill="#1F1738" />
      </svg>
    );
  }

  const dark = framed === 'dark';
  return (
    <span
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border shadow-xs',
        dark
          ? 'border-[#33285c] bg-[#1F1738]'
          : 'border-[#ece9ff] bg-white dark:border-[#33285c] dark:bg-[#1F1738]',
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 112 104" fill="none" className="h-[78%] w-[78%]">
        <line x1="18" y1="30" x2="10" y2="24" stroke="#6B5BFF" strokeWidth="5.8" strokeLinecap="round" />
        <line x1="28" y1="21" x2="22" y2="12" stroke="#6B5BFF" strokeWidth="5.8" strokeLinecap="round" />
        <line x1="40" y1="18" x2="39" y2="8" stroke="#6B5BFF" strokeWidth="5.8" strokeLinecap="round" />
        <circle cx="80" cy="43" r="23" fill="#FF8A6B" />
        <rect x="76.5" y="35" width="4.8" height="11" rx="2.4" fill="#FFFFFF" />
        <rect x="86.5" y="35" width="4.8" height="11" rx="2.4" fill="#FFFFFF" />
        <path d="M49 28C68 28 81 42 83 62C85 82 70 97 47 97H27C14 97 8.5 89 11 76L15 53C19 37 32 28 49 28Z" fill="#6B5BFF" />
        <ellipse cx="45" cy="61" rx="7.5" ry="11.2" fill="#FFFFFF" />
        <ellipse cx="64.5" cy="61" rx="7.5" ry="11.2" fill="#FFFFFF" />
        <ellipse cx="48.5" cy="62.5" rx="3.4" ry="5" fill="#1F1738" />
        <ellipse cx="68" cy="62.5" rx="3.4" ry="5" fill="#1F1738" />
      </svg>
    </span>
  );
}
