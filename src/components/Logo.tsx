/** The mark: a slot window that has landed on play. The app icons in public/icons draw the same shape. */
export default function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`flex-shrink-0 ${className}`} aria-hidden="true">
      <rect x="1" y="5" width="30" height="22" rx="6" className="fill-decidarr-primary" />
      <g className="fill-decidarr-on-primary">
        <rect x="5" y="14.5" width="4" height="3" rx="1.5" />
        <rect x="23" y="14.5" width="4" height="3" rx="1.5" />
        <path d="M12.5 10.7c0-.9 1-1.5 1.8-1l7 4.9c.9.7.9 2.1 0 2.8l-7 4.9c-.8.5-1.8-.1-1.8-1z" />
      </g>
    </svg>
  );
}
