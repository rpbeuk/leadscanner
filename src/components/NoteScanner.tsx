import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, Copy, Loader2, Mail, Trash2, Upload } from 'lucide-react';
import { isActualRepName } from '../lib/storage';
import { resizeImageForMobile } from '../lib/imageUtils';
import { getNoteEmailUrl } from '../lib/noteEmail';

interface NoteScannerProps {
  repName: string;
  recipientEmail: string;
  onRequireRepName: () => void;
  onScan: (images: string[], onProgress: (completed: number, total: number) => void) => Promise<string>;
}

type NotePage = { id: string; image: string };

export function NoteScanner({ repName, recipientEmail, onRequireRepName, onScan }: NoteScannerProps) {
  const [pages, setPages] = useState<NotePage[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [completedPages, setCompletedPages] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [transcription, setTranscription] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const busy = isReading || isScanning;

  const clearNotes = () => {
    setPages([]);
    setTranscription(null);
    setCompletedPages(0);
    setError(null);
    setCopyStatus('');
    if (cameraRef.current) cameraRef.current.value = '';
    if (uploadRef.current) uploadRef.current.value = '';
  };

  const openInput = (input: HTMLInputElement | null) => {
    if (!isActualRepName(repName)) {
      onRequireRepName();
      return;
    }
    input?.click();
  };

  const addPages = async (files: File[]) => {
    setIsReading(true);
    setError(null);
    try {
      const added: NotePage[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) throw new Error('Choose image files for your note pages.');
        const raw = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === 'string'
            ? resolve(reader.result) : reject(new Error(`Unable to read ${file.name}.`));
          reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
          reader.readAsDataURL(file);
        });
        added.push({ id: crypto.randomUUID(), image: await resizeImageForMobile(raw, 1536) });
      }
      setPages((current) => [...current, ...added]);
      setTranscription(null);
      setCopyStatus('');
    } catch (err) {
      console.error('Unable to add note pages:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsReading(false);
    }
  };

  const movePage = (index: number, direction: number) => {
    setTranscription(null);
    setCopyStatus('');
    setPages((current) => {
      const updated = [...current];
      const next = index + direction;
      [updated[index], updated[next]] = [updated[next], updated[index]];
      return updated;
    });
  };

  const scanPages = async () => {
    if (!isActualRepName(repName)) {
      onRequireRepName();
      return;
    }
    setIsScanning(true);
    setCompletedPages(0);
    setError(null);
    try {
      getNoteEmailUrl(recipientEmail, 'Checking recipient');
      const text = transcription ?? await onScan(pages.map((page) => page.image), (completed) => setCompletedPages(completed));
      setTranscription(text);
      window.location.href = getNoteEmailUrl(recipientEmail, text);
    } catch (err) {
      console.error('Note scanning failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsScanning(false);
    }
  };

  const copyText = async () => {
    if (transcription === null) return;
    try {
      await navigator.clipboard.writeText(transcription);
      setCopyStatus('Text copied.');
    } catch (err) {
      console.error('Could not copy scanned notes:', err);
      setError('Could not copy the text. Select and copy it from the text box below.');
    }
  };

  return (
    <section aria-labelledby="note-scanner-title" className="space-y-4">
      <div>
        <div className="flex items-center justify-between gap-3">
          <h1 id="note-scanner-title" className="text-xl font-bold">Note Scanner</h1>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Add one or more handwritten pages in reading order, then email their combined text to yourself.
        </p>
        <p className="mt-2 break-all text-sm text-slate-600">
          Default recipient (login email): <strong>{recipientEmail || 'Unavailable - sign in again'}</strong>
        </p>
      </div>
      <input
        ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          if (files.length) void addPages(files);
        }}
      />
      <input
        ref={uploadRef} type="file" accept="image/*" multiple className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          if (files.length) void addPages(files);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => openInput(cameraRef.current)}
          className="flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
          <Camera className="h-5 w-5" /> Take photo
        </button>
        <div className="flex items-center gap-2">
        <button type="button" disabled={busy} onClick={() => openInput(uploadRef.current)}
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold disabled:opacity-50">
          <Upload className="h-5 w-5" /> Add photos
        </button>
        <button
          type="button"
          onClick={clearNotes}
          disabled={busy || (pages.length === 0 && transcription === null)}
          title="Delete all note pages and text"
          aria-label="Delete all note pages and text"
          className="relative h-11 w-11 shrink-0 rounded-xl border border-red-200 bg-white text-red-700 hover:bg-red-50 disabled:opacity-30"
        >
          <Trash2 aria-hidden="true" className="absolute left-2 top-2 h-5 w-5 text-red-400" />
          <Trash2 aria-hidden="true" className="absolute bottom-2 right-2 h-5 w-5" />
        </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error} Your pages have been kept so you can retry.</p>}
      {pages.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Your note pages will appear here.
        </div>
      )}
      <ol className="space-y-2">
        {pages.map((page, index) => (
          <li key={page.id} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <img src={page.image} alt={`Note page ${index + 1}`} className="h-24 w-16 rounded object-contain" />
            <span className="flex-1 text-sm font-semibold">Page {index + 1}</span>
            <button type="button" disabled={busy || index === 0} onClick={() => movePage(index, -1)}
              aria-label={`Move page ${index + 1} up`} className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" disabled={busy || index === pages.length - 1} onClick={() => movePage(index, 1)}
              aria-label={`Move page ${index + 1} down`} className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-30">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button type="button" disabled={busy} onClick={() => {
              setPages((current) => current.filter((item) => item.id !== page.id));
              setTranscription(null);
              setCopyStatus('');
            }}
              aria-label={`Remove page ${index + 1}`} className="rounded-lg p-2 text-red-700 hover:bg-red-50 disabled:opacity-30">
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      <button type="button" disabled={busy || pages.length === 0 || !recipientEmail} onClick={() => void scanPages()}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#002B49] px-4 py-3 font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mail className="h-5 w-5" />}
        {isReading ? 'Adding pages...' : isScanning ? `Transcribing ${completedPages} of ${pages.length} pages...` : transcription !== null ? 'Open email draft' : 'Scan pages & email text'}
      </button>
      {transcription !== null && (
        <div className="space-y-2">
          <label htmlFor="note-transcription" className="block text-sm font-semibold">Combined text</label>
          <textarea id="note-transcription" value={transcription} rows={12}
            onChange={(event) => {
              setTranscription(event.target.value);
              setCopyStatus('');
            }}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button type="button" onClick={() => void copyText()}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold">
            <Copy className="h-4 w-4" /> Copy text
          </button>
          <p role="status" className="text-xs text-slate-600">{copyStatus}</p>
          <p className="text-xs text-slate-500">
            Your email app opens a draft; press Send there. If it does not open, or a long note is cut short by your email app, copy the full text above into an email. Nothing is sent automatically or saved as a lead.
          </p>
        </div>
      )}
      <p aria-live="polite" className="text-xs text-slate-500">
        {isScanning
          ? `${completedPages} of ${pages.length} pages transcribed.`
          : 'Shared and personal vocabulary corrections are applied automatically. Keep this page open until you have saved or sent the text.'}
      </p>
    </section>
  );
}
