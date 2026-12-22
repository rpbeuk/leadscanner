import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut } from 'lucide-react';

export type ScannerMode = 'leads' | 'notes' | 'posters';

const SCANNER_LABELS: Record<ScannerMode, string> = {
  leads: 'Lead Scanner',
  notes: 'Note Scanner',
  posters: 'Poster Scanner'
};

interface HeaderProps {
  campaignId: string;
  userEmail: string;
  isOnline: boolean;
  pendingSyncCount: number;
  onOpenSettings: () => void;
  onSignOut: () => void;
  scannerMode: ScannerMode;
  onScannerModeChange: (mode: ScannerMode) => void;
}

export const Header: React.FC<HeaderProps> = ({
  campaignId,
  userEmail,
  isOnline,
  pendingSyncCount,
  onOpenSettings,
  onSignOut,
  scannerMode,
  onScannerModeChange
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const brandRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !brandRef.current?.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        brandRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isMenuOpen]);

  return (
    <header className="sticky top-0 z-40 bg-[#002B49] text-white shadow-sm border-b border-blue-950/60 w-full">
      <div className="max-w-3xl mx-auto px-4 py-2.5 flex items-center justify-between">
        {/* Brand */}
        <div className="relative" ref={brandRef}>
          <button
            type="button"
            onClick={() => setIsMenuOpen((open) => !open)}
            aria-expanded={isMenuOpen}
            aria-controls="scanner-navigation"
            aria-label="Choose scanner"
            className="flex items-center gap-2 rounded-lg py-1 text-left hover:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400"
          >
            <div className="w-7 h-7 rounded-lg bg-white flex items-center justify-center p-1 shadow-sm shrink-0">
              <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
                <polygon points="50,15 88,80 12,80" fill="#002B49" />
                <circle cx="50" cy="58" r="16" fill="#EB690B" />
              </svg>
            </div>
            <span className="font-bold text-sm tracking-tight text-white">
              {SCANNER_LABELS[scannerMode]}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0" />
          </button>
          {isMenuOpen && (
            <nav id="scanner-navigation" aria-label="Scanner selection" className="absolute left-0 top-full mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1 text-slate-900 shadow-xl">
              {(['leads', 'notes', 'posters'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-current={scannerMode === mode ? 'page' : undefined}
                  onClick={() => {
                    onScannerModeChange(mode);
                    setIsMenuOpen(false);
                    brandRef.current?.querySelector('button')?.focus();
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-slate-100 ${scannerMode === mode ? 'bg-orange-50 text-orange-700' : ''}`}
                >
                  {SCANNER_LABELS[mode]}
                </button>
              ))}
            </nav>
          )}
        </div>

        {/* Single Combined Settings/Status Pill */}
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/80 hover:bg-blue-900 border border-blue-800/60 text-xs font-medium text-slate-200 transition-colors"
            title={`Signed in as ${userEmail} · Event settings`}
          >
            <span className="font-semibold text-white">{campaignId}</span>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                pendingSyncCount > 0
                  ? 'bg-amber-400 animate-pulse'
                  : isOnline
                    ? 'bg-emerald-400'
                    : 'bg-rose-400'
              }`}
              title={pendingSyncCount > 0 ? `${pendingSyncCount} pending sync` : isOnline ? 'Online' : 'Offline'}
            />
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-full border border-blue-800/60 bg-blue-950/80 p-2 text-slate-200 transition-colors hover:bg-blue-900"
            title={`Sign out (${userEmail})`}
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
