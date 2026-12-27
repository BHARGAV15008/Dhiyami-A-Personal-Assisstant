import { useId } from 'react';

interface DhiyamiLogoProps {
  size?: number;
  animated?: boolean;
  surface?: 'auto' | 'dark';
  className?: string;
}

/**
 * Signature geometric emblem for Dhiyami — combines a faceted compass
 * crest, sculpted "D" aperture, and luminous four-point dawn star representing
 * wisdom and awakening intelligence.
 */
export function DhiyamiLogo({
  size = 24,
  animated = false,
  surface = 'auto',
  className = '',
}: DhiyamiLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradRing = `dhy-ring-${uid}`;
  const gradArc = `dhy-arc-${uid}`;
  const gradStar = `dhy-star-${uid}`;
  const gradBg = `dhy-bg-${uid}`;
  const gradGlow = `dhy-glow-${uid}`;
  const isCompact = size <= 32;
  const darkOnly = surface === 'dark';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradBg} x1="16" y1="12" x2="104" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={darkOnly ? '#0c2331' : '#08202d'} />
          <stop offset="55%" stopColor={darkOnly ? '#071420' : '#0b1824'} />
          <stop offset="100%" stopColor={darkOnly ? '#040910' : '#071018'} />
        </linearGradient>

        <linearGradient id={gradRing} x1="14" y1="14" x2="106" y2="106" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="48%" stopColor="#06b6d4" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>

        <linearGradient id={gradArc} x1="34" y1="24" x2="92" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="38%" stopColor="#22d3ee" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>

        <linearGradient id={gradStar} x1="48" y1="42" x2="72" y2="78" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef3c7" />
          <stop offset="55%" stopColor="#fde68a" />
          <stop offset="100%" stopColor="#67e8f9" />
        </linearGradient>

        <radialGradient id={gradGlow} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.45" />
          <stop offset="60%" stopColor="#0891b2" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#0891b2" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft ambient core glow behind large emblems */}
      {!isCompact && (
        <circle
          cx="60"
          cy="60"
          r="56"
          fill={`url(#${gradGlow})`}
          className={animated ? 'dhy-wake-halo' : undefined}
        />
      )}

      {/* Faceted octagonal rounded shield container */}
      <rect
        x="10"
        y="10"
        width="100"
        height="100"
        rx="28"
        fill={`url(#${gradBg})`}
        stroke={`url(#${gradRing})`}
        strokeWidth={isCompact ? '5.5' : '2.8'}
      />

      {/* Cardinal compass petals (subtle wisdom lotus geometry) */}
      {!isCompact && (
        <g
          opacity="0.34"
          className={animated ? 'dhy-wake-orbit' : undefined}
          style={{ transformOrigin: '60px 60px' }}
        >
          <path
            d="M60 18 L66 31 L60 36 L54 31 Z M60 102 L66 89 L60 84 L54 89 Z M18 60 L31 54 L36 60 L31 66 Z M102 60 L89 54 L84 60 L89 66 Z"
            fill="#67e8f9"
          />
          <circle cx="60" cy="60" r="39" stroke="#67e8f9" strokeWidth="1.2" strokeDasharray="6 10" />
        </g>
      )}

      {/* Sculpted luminous "D" aperture ribbon */}
      <path
        d="M42 33 H59 C76.5 33 88 44.2 88 60 C88 75.8 76.5 87 59 87 H42 C39.8 87 38 85.2 38 83 V37 C38 34.8 39.8 33 42 33 Z"
        stroke={`url(#${gradArc})`}
        strokeWidth={isCompact ? '7.5' : '6'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Inner horizon spine for refined "D" balance */}
      {!isCompact && (
        <path
          d="M48 44 V76"
          stroke="#67e8f9"
          strokeOpacity="0.45"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}

      {/* Central awakening four-point dawn star */}
      <g
        className={animated ? 'dhy-wake-star' : undefined}
        style={{ transformOrigin: '62px 60px' }}
      >
        <path
          d="M62 44.5 C63.2 53.4 66.6 56.8 75.5 58 C66.6 59.2 63.2 62.6 62 71.5 C60.8 62.6 57.4 59.2 48.5 58 C57.4 56.8 60.8 53.4 62 44.5 Z"
          fill={`url(#${gradStar})`}
        />
        <circle cx="62" cy="58" r={isCompact ? '3.5' : '2.8'} fill="#fffbeb" />
      </g>
    </svg>
  );
}
