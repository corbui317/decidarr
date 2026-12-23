interface PoolCountDisplayProps {
  poolCount?: number | null;
  totalItems?: number;
  emptyReason?: string | null;
  loadingPoolCount?: boolean;
}

import { formatNumber, pluralNoun } from '@/lib/format';

export default function PoolCountDisplay({
  poolCount,
  totalItems,
  emptyReason,
  loadingPoolCount,
}: PoolCountDisplayProps) {
  return (
    <div
      className={`rounded-[10px] px-3 py-2.5 text-sm ${
        !loadingPoolCount && poolCount === 0 ? 'bg-decidarr-error/10 text-decidarr-error' : 'bg-decidarr-well text-decidarr-text-muted'
      }`}
    >
      {loadingPoolCount ? (
        <span>Calculating...</span>
      ) : poolCount === 0 ? (
        <>
          <p className="font-medium">{totalItems === 0 ? 'This library is empty' : 'No items match your filters'}</p>
          {emptyReason && <p className="mt-1 text-xs">{emptyReason}</p>}
        </>
      ) : (
        <span className="tabular-nums">
          <span className="font-bold text-decidarr-text">{formatNumber(poolCount ?? 0)}</span>
          {totalItems && poolCount !== totalItems && <span> / {formatNumber(totalItems)}</span>}
          <span className="ml-1">{pluralNoun(poolCount ?? 0, 'item')} match</span>
        </span>
      )}
    </div>
  );
}
