import React, { useId } from 'react';

export interface DhiyamiBrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  phase?: 'idle' | 'listening' | 'thinking' | 'speaking';
  awake?: boolean;
  subtitle?: string;
  caption?: string;
  showWordmark?: boolean;
}

const DIM_MAP = {
  sm: 38,
  md: 54,
  lg: 96,
} as const;

const TICKS = Array.from({ length: 48 }, (_, i) => i * 7.5);

const WING_PATHS = [
  'M54 109 C40 98 23 80 12 55 C28 68 44 84 58 98 Z',
  'M57 112 C41 105 24 95 13 78 C29 87 46 96 60 104 Z',
  'M60 115 C44 113 29 108 16 98 C32 102 48 106 62 110 Z',
  'M63 117 C48 120 34 120 21 116 C37 115 51 114 64 112 Z',
];

export const DhiyamiBrandLogo: React.FC<DhiyamiBrandLogoProps> = ({
  size = 'md',
  phase = 'idle',
  awake = false,
  subtitle,
  caption,
  showWordmark = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const px = DIM_MAP[size];
  const isBusy = phase !== 'idle' || awake;
  const statusLabel = awake ? 'AWAKE' : phase === 'idle' ? 'ONLINE' : phase.toUpperCase();

  return (
    <div className={`dh-logo dh-logo-${size} ${isBusy ? 'is-busy' : ''} ${awake ? 'is-awake' : ''}`}>
      <div className="dh-emblem" style={{ width: px, height: px }} aria-hidden>
        <div className="dh-emblem-aura" />
        <div className="dh-emblem-shine" />
        <svg viewBox="0 0 160 160" className="dh-svg" fill="none">
          <defs>
            <linearGradient id={`dh-metal-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="26%" stopColor="#e6fbff" stopOpacity="0.98" />
              <stop offset="52%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0.98" />
              <stop offset="78%" stopColor="#a78bfa" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.96" />
            </linearGradient>
            <linearGradient id={`dh-wing-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0.55" />
              <stop offset="55%" stopColor="#c4b5fd" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0.05" />
            </linearGradient>
            <linearGradient id={`dh-crest-${uid}`} x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="45%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#818cf8" stopOpacity="0.06" />
            </linearGradient>
            <radialGradient id={`dh-core-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="34%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0.96" />
              <stop offset="72%" stopColor="#818cf8" stopOpacity="0.45" />
              <stop offset="100%" stopColor="var(--acc, #3ee6ff)" stopOpacity="0" />
            </radialGradient>
            <filter id={`dh-glow-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id={`dh-soft-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="4.5" />
            </filter>
          </defs>

          {/* Orbital halo: three intersecting astrolabe ellipses */}
          <g className="dh-orbits" stroke="var(--acc, #3ee6ff)" strokeWidth="0.9" opacity="0.34">
            <ellipse cx="80" cy="80" rx="73" ry="27" transform="rotate(-28 80 80)" />
            <ellipse cx="80" cy="80" rx="73" ry="27" transform="rotate(28 80 80)" opacity="0.72" />
            <ellipse cx="80" cy="80" rx="70" ry="18" strokeDasharray="4 8" opacity="0.5" />
          </g>

          {/* Winged filigree sweeping up from the base of the crest */}
          <g
            className="dh-wings"
            fill={`url(#dh-wing-${uid})`}
            stroke={`url(#dh-metal-${uid})`}
            strokeWidth="0.8"
            strokeOpacity="0.55"
            strokeLinejoin="round"
          >
            <g className="dh-wing dh-wing-left">
              {WING_PATHS.map((d, i) => (
                <path key={d} d={d} opacity={1 - i * 0.1} />
              ))}
              <path d="M56 107 C44 93 33 77 25 60" strokeOpacity="0.5" fill="none" />
            </g>
            <g className="dh-wing dh-wing-right" transform="translate(160 0) scale(-1 1)">
              {WING_PATHS.map((d, i) => (
                <path key={d} d={d} opacity={1 - i * 0.1} />
              ))}
              <path d="M56 107 C44 93 33 77 25 60" strokeOpacity="0.5" fill="none" />
            </g>
          </g>

          {/* Precision 48-tick azimuth dial */}
          <g className="dh-ring-outer">
            <circle
              cx="80"
              cy="80"
              r="61"
              stroke="var(--acc, #3ee6ff)"
              strokeOpacity="0.24"
              strokeWidth="1"
              strokeDasharray="20 5 3 5"
            />
            {TICKS.map((deg, i) => {
              const major = i % 6 === 0;
              const medium = i % 2 === 0;
              return (
                <line
                  key={deg}
                  x1="80"
                  y1={major ? '8' : medium ? '10.5' : '12'}
                  x2="80"
                  y2="15"
                  stroke={major ? '#ffffff' : 'var(--acc, #3ee6ff)'}
                  strokeOpacity={major ? '0.95' : medium ? '0.58' : '0.3'}
                  strokeWidth={major ? '1.8' : medium ? '1.1' : '0.8'}
                  transform={`rotate(${deg} 80 80)`}
                />
              );
            })}
          </g>

          {/* Counter-rotating gyro tracks */}
          <g className="dh-ring-inner">
            <circle
              cx="80"
              cy="80"
              r="50"
              stroke={`url(#dh-metal-${uid})`}
              strokeOpacity="0.78"
              strokeWidth="1.7"
              strokeDasharray="40 12 5 12"
            />
            <circle
              cx="80"
              cy="80"
              r="44"
              stroke="var(--acc, #3ee6ff)"
              strokeOpacity="0.34"
              strokeWidth="1"
              strokeDasharray="9 9"
            />
            <circle cx="80" cy="30" r="2.2" fill="#ffffff" />
            <circle cx="80" cy="130" r="2.2" fill="var(--acc, #3ee6ff)" />
            <circle cx="30" cy="80" r="1.6" fill="var(--acc, #3ee6ff)" opacity="0.8" />
            <circle cx="130" cy="80" r="1.6" fill="var(--acc, #3ee6ff)" opacity="0.8" />
          </g>

          {/* Faceted crest, sculpted D monogram and living core jewel */}
          <g className="dh-crest">
            <path
              d="M80 36 L112 54 V106 L80 124 L48 106 V54 Z"
              fill={`url(#dh-crest-${uid})`}
              stroke={`url(#dh-metal-${uid})`}
              strokeOpacity="0.9"
              strokeWidth="1.8"
              strokeLinejoin="round"
              filter={`url(#dh-glow-${uid})`}
            />
            <path
              d="M80 44 L105 59 V101 L80 116 L55 101 V59 Z"
              stroke="var(--acc, #3ee6ff)"
              strokeOpacity="0.78"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <path
              d="M68 62 H82 C93 62 100 70 100 80 C100 90 93 98 82 98 H68 V87 H82 C87 87 90 84 90 80 C90 76 87 73 82 73 H68 Z"
              fill={`url(#dh-metal-${uid})`}
              stroke="#ffffff"
              strokeOpacity="0.42"
              strokeWidth="0.7"
              strokeLinejoin="round"
            />
            <path
              d="M72 65 H81 C90 65 96 71 97 79"
              stroke="#ffffff"
              strokeOpacity="0.68"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
            <circle cx="82" cy="80" r="7" fill="var(--acc, #3ee6ff)" opacity="0.38" filter={`url(#dh-soft-${uid})`} />
            <polygon
              points="82,74.4 87.2,80 82,85.6 76.8,80"
              fill={`url(#dh-core-${uid})`}
              className="dh-core-halo"
            />
            <polygon points="82,77.6 84.6,80 82,82.4 79.4,80" fill="#ffffff" />
          </g>

          {/* Twinkling star nodes */}
          <g className="dh-sparks" fill="#ffffff">
            <circle className="dh-spark" cx="25" cy="39" r="1.7" />
            <circle className="dh-spark" cx="136" cy="35" r="1.3" />
            <circle className="dh-spark" cx="145" cy="108" r="1.5" />
            <circle className="dh-spark" cx="20" cy="113" r="1.2" />
            <circle className="dh-spark" cx="80" cy="17" r="1.4" />
          </g>
        </svg>
      </div>

      {showWordmark && (
        <div className="dh-copy">
          <div className="dh-wordmark-row">
            <span className="dh-wordmark" data-text="DHIYAMI">DHIYAMI</span>
            <span className={`dh-live-pill ${isBusy ? 'is-on' : ''}`}>
              <i aria-hidden />
              {statusLabel}
            </span>
          </div>

          <div className="dh-beam" aria-hidden>
            <span className="dh-beam-pulse" />
          </div>

          <div className="dh-meta-row">
            {subtitle && <span className="dh-subtitle">{subtitle}</span>}
            {caption && <span className="dh-caption">· {caption}</span>}
          </div>

          {awake && (
            <div className="dh-eq" aria-hidden>
              <span /><span /><span /><span /><span /><span /><span />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
