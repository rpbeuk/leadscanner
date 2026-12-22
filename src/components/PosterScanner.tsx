import { useRef, useState } from 'react';
import { Camera, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import { processPosterImage } from '../lib/ocrEngine';
import { exportPosterEntries, loadPosterEntries, savePosterEntries, type PosterEntry } from '../lib/posterEntries';

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Could not read the selected image.'));
    reader.onerror = () => reject(reader.error || new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

export function PosterScanner({ userId }: { userId: string }) {
  const [initial] = useState(() => {
    try {
      return { entries: loadPosterEntries(userId), error: null };
    } catch (error) {
      return { entries: [] as PosterEntry[], error: `Could not load saved posters: ${error instanceof Error ? error.message : String(error)}` };
    }
  });
  const [entries, setEntries] = useState(initial.entries);
  const [error, setError] = useState<string | null>(initial.error);
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);

  const scan = async (dataUrl: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await processPosterImage(dataUrl);
      const entry: PosterEntry = { ...result, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      const updated = [...entries, entry];
      savePosterEntries(userId, updated);
      setEntries(updated);
      setImage(null);
    } catch (err) {
      console.error('Poster scan or local save failed:', err);
      setError(`Could not save this poster: ${err instanceof Error ? err.message : String(err)}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  const selectImage = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setImage(null);
    try {
      const dataUrl = await readImage(file);
      setImage(dataUrl);
      await scan(dataUrl);
    } catch (err) {
      console.error('Could not read poster image:', err);
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const remove = (id: string) => {
    try {
      const updated = entries.filter((entry) => entry.id !== id);
      savePosterEntries(userId, updated);
      setEntries(updated);
      setError(null);
    } catch (err) {
      console.error('Could not remove poster:', err);
      setError(`Could not remove this poster: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const download = () => {
    try {
      exportPosterEntries(entries);
      setError(null);
    } catch (err) {
      console.error('Could not export posters:', err);
      setError(`Could not export posters: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <section className="space-y-4 pb-24">
      <h1 className="text-xl font-bold text-slate-900">Poster Scanner</h1>
      <p className="text-sm text-slate-600">Scan a poster to capture its last author and their institute. Entries are saved on this device only; check uncertain or missing details in Excel.</p>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void selectImage(file); }} />
      <input ref={upload} type="file" accept="image/*" className="hidden"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void selectImage(file); }} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !!initial.error} onClick={() => camera.current?.click()}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-orange-600 px-3 text-sm font-semibold text-white disabled:opacity-50">
          <Camera className="h-5 w-5" /> Take photo
        </button>
        <button type="button" disabled={busy || !!initial.error} onClick={() => upload.current?.click()}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold disabled:opacity-50">
          <Upload className="h-5 w-5" /> Image
        </button>
      </div>
      {busy && <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Analyzing poster...</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {image && !busy && <button type="button" onClick={() => void scan(image)} disabled={!!initial.error}
        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Retry poster</button>}
      <button type="button" onClick={download} disabled={!entries.length || busy || !!initial.error}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#002B49] px-3 text-sm font-semibold text-white disabled:opacity-50">
        <FileSpreadsheet className="h-5 w-5" /> Download Excel
      </button>
      {entries.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Scanned posters will appear here.</p>}
      <ul className="space-y-2">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-bold text-slate-900">{entry.title || 'Poster title not identified'}</h2>
              <button type="button" disabled={busy} onClick={() => remove(entry.id)} aria-label={`Remove ${entry.title || 'poster'}`}
                className="shrink-0 rounded-lg p-2 text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
            </div>
            <p className="mt-2 text-sm"><span className="font-semibold">Last author:</span> {entry.author || 'Not identified'}</p>
            <p className="mt-1 text-sm"><span className="font-semibold">Institute:</span> {entry.institute || 'Not identified'}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
