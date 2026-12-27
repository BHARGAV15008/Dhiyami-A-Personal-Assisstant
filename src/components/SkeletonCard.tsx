export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div
      className="animate-pulse rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
      aria-busy="true"
      aria-label="Loading content"
    >
      <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="mt-3 space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-3 rounded bg-slate-100 dark:bg-slate-800/70"
            style={{ width: `${Math.max(45, 92 - i * 16)}%` }}
          />
        ))}
      </div>
    </div>
  );
}
