export function ProductGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-12">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="animate-pulse">
          <div className="aspect-[3/4] rounded-2xl bg-[#EFECE6]" />
          <div className="mt-3.5 flex items-center justify-between gap-4">
            <div className="h-3.5 w-28 rounded-full bg-[#EFECE6]" />
            <div className="h-3 w-12 rounded-full bg-[#EFECE6]" />
          </div>
          <div className="mt-2 h-4 w-44 rounded-full bg-[#EFECE6]" />
          <div className="mt-2 h-3.5 w-16 rounded-full bg-[#EFECE6]" />
        </div>
      ))}
    </div>
  );
}

export function PanelSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="border border-[#E5E0D8] rounded-2xl bg-white p-6 space-y-3 animate-pulse">
      <div className="h-5 w-44 rounded-full bg-[#EFECE6]" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-11 rounded-xl bg-[#F4F2EE]" />
      ))}
    </div>
  );
}
