export interface BrandLogoProps {
  variant?: 'full' | 'mark';
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  darkBackdrop?: boolean;
  className?: string;
}

const FULL_IMAGE_HEIGHT_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-10',
  md: 'h-12',
  lg: 'h-16',
};

const MARK_SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-9 w-9',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
};

export function BrandLogo({
  variant = 'full',
  size = 'md',
  subtitle,
  darkBackdrop = false,
  className = '',
}: BrandLogoProps) {
  const frameToneClass = darkBackdrop
    ? 'border border-white/20 bg-[#FAF9F2] shadow-[0_4px_14px_rgba(15,23,42,0.28)]'
    : variant === 'mark'
      ? 'border border-[var(--color-border)] bg-white shadow-[var(--shadow-xs)]'
      : 'border border-[var(--color-border)] bg-[#FAF9F2] shadow-[var(--shadow-xs)]';

  const subtitleToneClass = darkBackdrop
    ? 'text-[#CBD5E1]'
    : 'text-[var(--color-text-muted)]';

  return (
    <div className={`inline-flex flex-col ${className}`}>
      {variant === 'mark' ? (
        <div
          className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-input)] p-0.5 ${MARK_SIZE_CLASSES[size]} ${frameToneClass}`}
        >
          <img
            src="/edudrishti-mark.png"
            alt="EduDrishti"
            className="h-full w-full object-contain select-none"
          />
        </div>
      ) : (
        <div
          className={`inline-flex w-fit items-center justify-center overflow-hidden rounded-[var(--radius-card)] ${frameToneClass}`}
        >
          <img
            src="/edudrishti-logo.jpg"
            alt="EduDrishti — Learn • Prepare • Grow"
            className={`block w-auto max-w-full object-contain select-none ${FULL_IMAGE_HEIGHT_CLASSES[size]}`}
          />
        </div>
      )}

      {subtitle && (
        <span className={`mt-1.5 text-xs font-medium leading-snug ${subtitleToneClass}`}>
          {subtitle}
        </span>
      )}
    </div>
  );
}

export default BrandLogo;
