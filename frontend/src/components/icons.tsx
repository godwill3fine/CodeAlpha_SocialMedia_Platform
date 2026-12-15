/** Small outline icons in the same chunky style as the rest of the site. They are decorative: buttons carry their own text. */
interface IconProps {
  className?: string;
}

const common = {
  viewBox: '0 0 24 24',
  width: 20,
  height: 20,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

export function HeartIcon({ filled = false, className }: IconProps & { filled?: boolean }) {
  return (
    <svg {...common} className={className} fill={filled ? '#e8455f' : 'none'}>
      <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
    </svg>
  );
}

export function CommentIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M20.5 11.5a7.5 7.5 0 0 1-10.9 6.7L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20.5 11.5Z" />
    </svg>
  );
}

export function PhotoIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <rect x="3.5" y="6" width="17" height="13" rx="3" />
      <circle cx="12" cy="12.5" r="3.2" />
      <path d="M8.5 6 9.7 4h4.6l1.2 2" />
    </svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className} width={16} height={16}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}
