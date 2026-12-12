// SA4E-445 — Chính sách khuyến nghị (CONVERGED / PROGRESS / PIVOT / ROLLBACK).
import { round2 } from './util.mjs';

export function decide({ H, deltaH, hardViolations, prev }) {
  if (H <= 10 && hardViolations === 0) return { recommendation: 'CONVERGED', reason: 'H <= 10 và 0 vi phạm bất biến cứng' };
  if (deltaH === null) return { recommendation: 'PROGRESS', reason: 'baseline — chưa có scorecard trước để so sánh ΔH' };
  if (deltaH > 2) return { recommendation: 'ROLLBACK', reason: `ΔH = ${round2(deltaH)} > +2 (tệ đi)` };
  if (deltaH <= -5) {
    const reg = (prev?.metricsPillars || []).filter((p) => p.deltaD > 10);
    return {
      recommendation: 'PROGRESS',
      reason: reg.length ? `ΔH = ${round2(deltaH)} nhưng trụ tụt ${reg.map((p) => p.id).join(',')} — sửa regression trước` : `ΔH = ${round2(deltaH)} (tiến bộ sạch)`,
      regressionPillars: reg.map((p) => p.id),
    };
  }
  const plateau = prev && typeof prev.deltaH === 'number' && Math.abs(prev.deltaH) < 3 && Math.abs(deltaH) < 3;
  if (plateau && H > 15) return { recommendation: 'PIVOT', reason: '2 vòng |ΔH| < 3 mà H > 15 → kiến trúc đụng trần, cấm vá thêm điều kiện con' };
  return { recommendation: 'PROGRESS', reason: `ΔH = ${round2(deltaH)} (|ΔH| < 5, chưa đủ điều kiện nhánh khác)` };
}
