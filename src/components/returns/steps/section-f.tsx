'use client';
import { ALL_ANALYSES } from '@/domain/ar1/build';
import { CutText } from '@/components/ui';
import type { ReturnView } from '../step-parts';

/** The analysis mTool works out from section E, shown here to check. */
export function SectionF({ view }: { view: ReturnView }) {
  const f = view.data.f;
  const total = Number(f.total) || 0;
  const pct = (n: string) => (total ? `${((Number(n) / total) * 100).toFixed(2)}%` : '');
  const row = (label: string, shares: string | number, holding: string) => (
    <tr key={label}>
      <td>
        <CutText text={label} />
      </td>
      <td className="num">{Number(shares).toLocaleString('en')}</td>
      <td className="num">{holding}</td>
    </tr>
  );
  return (
    <section className="sec">
      <table className="t">
        <caption className="sr-only">Analysis of shareholdings</caption>
        <thead>
          <tr>
            <th>Category</th>
            <th className="num">Shares</th>
            <th className="num">Holding</th>
          </tr>
        </thead>
        <tbody>
          {ALL_ANALYSES.map((k) => row(k, f.byAnalysis[k] ?? 0, pct(f.byAnalysis[k] ?? '0')))}
          {Number(f.unclassified)
            ? row('Not classified', f.unclassified, pct(f.unclassified))
            : null}
          {row('Total', total, total ? '100.00%' : '')}
        </tbody>
      </table>
    </section>
  );
}
