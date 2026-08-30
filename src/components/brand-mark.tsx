type BrandMarkProps = {
  className?: string;
};

/** A compact systems mark: three connected nodes around one shared centre. */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg className={className} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path
        d="M12.2 13.3 20 20M27.8 13.3 20 20M20 20v8.3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12.2" cy="13.3" r="3.35" fill="white" stroke="currentColor" strokeWidth="2" />
      <circle cx="27.8" cy="13.3" r="3.35" fill="white" stroke="currentColor" strokeWidth="2" />
      <circle cx="20" cy="28.3" r="3.35" fill="white" stroke="currentColor" strokeWidth="2" />
      <circle cx="20" cy="20" r="3.65" fill="currentColor" />
      <circle cx="20" cy="20" r="1.15" fill="white" />
    </svg>
  );
}
