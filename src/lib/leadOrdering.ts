import type { Lead } from '../types';

export function compareLeadsInScanOrder(a: Lead, b: Lead): number {
  return Number(Boolean(a.processing)) - Number(Boolean(b.processing))
    || Date.parse(a.created_at) - Date.parse(b.created_at)
    || (a.processing_number ?? 0) - (b.processing_number ?? 0);
}
