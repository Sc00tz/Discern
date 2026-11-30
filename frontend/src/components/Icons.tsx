import type { ReactElement } from "react";

const paths: Record<string, ReactElement> = {
  chevron: <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />,
  folder: <path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.4 1.5h5.9a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-10.9a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  stack: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="2" y="5" width="9" height="9" rx="1" />
      <path d="M5 2.5h8a.5.5 0 0 1 .5.5v8" />
    </g>
  ),
  disc: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="8" cy="8" r="6.2" />
      <circle cx="8" cy="8" r="1.6" />
    </g>
  ),
  note: <path d="M6 12.2V3.5l7-1.5v8.7M6 12.2a2 2 0 1 1-2-2 2 2 0 0 1 2 2zm7-1.5a2 2 0 1 1-2-2 2 2 0 0 1 2 2z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />,
  add: <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />,
  save: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
      <path d="M2.5 2.5h9l2 2v9h-11z" />
      <path d="M5 2.5v3.5h5V2.5M5 13.5V9.5h6v4" />
    </g>
  ),
  remove: <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />,
  cluster: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="5" cy="5" r="2.2" />
      <circle cx="11" cy="5" r="2.2" />
      <circle cx="8" cy="11" r="2.2" />
    </g>
  ),
  lookup: (
    <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <circle cx="7" cy="7" r="4.3" />
      <path d="M10.2 10.2l3.3 3.3" />
    </g>
  ),
  scan: <path d="M1.5 8h1.8l1.4-4 2.2 8 2.2-10 2 9 1.3-3h2.1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />,
  refresh: <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />,
  options: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M2.5 4.5h11M2.5 11.5h11" />
      <circle cx="6" cy="4.5" r="1.7" fill="var(--panel)" />
      <circle cx="10.5" cy="11.5" r="1.7" fill="var(--panel)" />
    </g>
  ),
  undo: <path d="M5 4.5L2.5 7 5 9.5M2.8 7h6.7a3.5 3.5 0 0 1 0 7H7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />,
  warn: <path d="M8 2l6.5 11.5h-13zM8 6.5v3.2M8 11.6v.1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />,
};

export function Icon({ name, size = 16, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
