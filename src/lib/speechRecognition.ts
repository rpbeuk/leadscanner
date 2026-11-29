export interface SpeechResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

export interface NoteSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function createNoteSpeechRecognition(): NoteSpeechRecognition | null {
  const browser = window as Window & {
    SpeechRecognition?: new () => NoteSpeechRecognition;
    webkitSpeechRecognition?: new () => NoteSpeechRecognition;
  };
  const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
  return Recognition ? new Recognition() : null;
}

export function appendNoteText(existing: string, added: string): string {
  return [existing.trim(), added.trim()].filter(Boolean).join('\n\n');
}
