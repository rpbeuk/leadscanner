import * as XLSX from 'xlsx-js-style';

export interface PosterEntry {
  id: string;
  title: string;
  author: string;
  institute: string;
  createdAt: string;
}

function storageKey(userId: string): string {
  return `leadscanner_poster_entries_${userId}`;
}

export function loadPosterEntries(userId: string): PosterEntry[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every((item) =>
    item && typeof item === 'object' &&
    ['id', 'title', 'author', 'institute', 'createdAt'].every((key) => typeof item[key] === 'string')
  )) {
    throw new Error('Saved poster entries are invalid and cannot be loaded.');
  }
  return value;
}

export function savePosterEntries(userId: string, entries: PosterEntry[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(entries));
}

export function exportPosterEntries(entries: PosterEntry[]): void {
  const worksheet = XLSX.utils.aoa_to_sheet([
    ['Poster title', 'Last author', 'Last author institute'],
    ...entries.map((entry) => [entry.title, entry.author, entry.institute])
  ]);
  worksheet['!cols'] = [{ wch: 60 }, { wch: 35 }, { wch: 60 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Posters');
  XLSX.writeFile(workbook, `Posters_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
