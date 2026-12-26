import React from 'react';

export const SkeletonCard: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div
    role="status"
    aria-label="Loading"
    className={`rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5 animate-pulse min-h-[108px] ${className}`}
  >
    <div className="h-3.5 w-1/3 rounded bg-white/10" />
    {Array.from({ length: lines }).map((_, i) => (
      <div
        key={i}
        className={`h-2.5 rounded bg-white/[0.07] ${i === lines - 1 ? 'w-2/3' : 'w-full'}`}
      />
    ))}
  </div>
);

export const SkeletonGrid: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    {Array.from({ length: count }).map((_, i) => (
      <SkeletonCard key={i} />
    ))}
  </div>
);

export const EmptyStateCard: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-6 text-center space-y-2 min-h-[132px] flex flex-col items-center justify-center">
    <div className="text-xs font-semibold text-slate-200">{title}</div>
    <p className="text-[11px] text-slate-400 max-w-md">{description}</p>
    {actionLabel && onAction && (
      <button
        onClick={onAction}
        className="mt-1 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 hover:bg-cyan-500/30 cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
