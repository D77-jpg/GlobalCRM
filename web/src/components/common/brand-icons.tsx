import * as React from 'react';
import { cn } from '@/lib/utils';

export interface BrandIconProps extends React.SVGProps<SVGSVGElement> {
  /** Use authentic brand color by default; set monochrome when rendered on a dark/solid colored button. */
  monochrome?: boolean;
}

/** Authentic WhatsApp brand mark (chat bubble + phone handset). */
export function WhatsAppIcon({ className, monochrome = false, ...props }: BrandIconProps): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('h-3.5 w-3.5 shrink-0', !monochrome && 'text-[#25D366]', className)}
      {...props}
    >
      <path
        fill="currentColor"
        d="M12.03 2C6.51 2 2.04 6.47 2.04 11.98c0 1.94.56 3.76 1.53 5.3L2 22l4.86-1.54a9.93 9.93 0 0 0 5.17 1.44h.01c5.51 0 9.96-4.47 9.96-9.98C22 6.47 17.54 2 12.03 2Zm0 18.23h-.01a8.26 8.26 0 0 1-4.21-1.15l-.3-.18-2.88.91.94-2.81-.2-.31a8.23 8.23 0 0 1-1.26-4.41c0-4.56 3.71-8.27 8.28-8.27 2.21 0 4.29.86 5.85 2.43a8.21 8.21 0 0 1 2.42 5.85c0 4.56-3.71 8.27-8.27 8.27l-.36-.33Z"
      />
      <path
        fill="currentColor"
        d="M16.56 14.37c-.25-.13-1.47-.73-1.7-.81-.23-.08-.39-.13-.56.12-.17.25-.64.81-.79.98-.14.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.12-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.23.25-.87.85-.87 2.07s.89 2.4 1.01 2.57c.13.17 1.75 2.67 4.24 3.75.59.26 1.06.41 1.42.52.6.19 1.14.16 1.57.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.3Z"
      />
    </svg>
  );
}

/** Authentic LinkedIn rounded-square 'in' brand mark. */
export function LinkedInIcon({ className, monochrome = false, ...props }: BrandIconProps): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('h-3.5 w-3.5 shrink-0', !monochrome && 'text-[#0A66C2]', className)}
      {...props}
    >
      <path
        fill="currentColor"
        d="M19.5 3h-15A1.5 1.5 0 0 0 3 4.5v15A1.5 1.5 0 0 0 4.5 21h15a1.5 1.5 0 0 0 1.5-1.5v-15A1.5 1.5 0 0 0 19.5 3ZM8.34 18.34H5.67V9.75h2.67v8.59ZM7 8.58a1.55 1.55 0 1 1 0-3.1 1.55 1.55 0 0 1 0 3.1Zm11.34 9.76h-2.67v-4.18c0-1-.02-2.28-1.39-2.28-1.39 0-1.6 1.08-1.6 2.2v4.26h-2.67V9.75h2.56v1.17h.04c.36-.67 1.23-1.39 2.53-1.39 2.7 0 3.2 1.78 3.2 4.09v4.72Z"
      />
    </svg>
  );
}

/** Authentic Instagram camera-outline brand mark. */
export function InstagramIcon({ className, monochrome = false, ...props }: BrandIconProps): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('h-3.5 w-3.5 shrink-0', !monochrome && 'text-[#E1306C]', className)}
      {...props}
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" stroke="currentColor" strokeWidth="2.1" />
      <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="2.1" />
      <circle cx="17.5" cy="6.6" r="1.2" fill="currentColor" />
    </svg>
  );
}

/** Authentic Facebook rounded 'f' brand mark. */
export function FacebookIcon({ className, monochrome = false, ...props }: BrandIconProps): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('h-3.5 w-3.5 shrink-0', !monochrome && 'text-[#1877F2]', className)}
      {...props}
    >
      <path
        fill="currentColor"
        d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.78-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.44 2.91h-2.34V22c4.78-.76 8.43-4.92 8.43-9.94Z"
      />
    </svg>
  );
}
