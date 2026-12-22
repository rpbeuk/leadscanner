import type { Lead, ConfidenceFlag } from '../types';
import { matchCrmAccount } from './crmAccounts';
import { resizeImageForMobile } from './imageUtils';
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase';
import { applyPersonalOcrCorrections } from './personalizedOcr';

export const ENGINES = { azure: true, claude: false, gemini: false };

type FieldKey = 'first_name' | 'last_name' | 'email' | 'institute' | 'department' | 'notes';
const FIELD_KEYS: FieldKey[] = ['first_name', 'last_name', 'email', 'institute', 'department', 'notes'];
type Box = [number, number, number, number];

type Extracted = {
  first_name: string;
  last_name: string;
  email: string;
  institute: string;
  department: string;
  notes: string;
  newsletter_opt_in: boolean;
  confidence_flags: ConfidenceFlag[];
  boxes: Partial<Record<FieldKey, Box>>;
};

const KEY_GEMINI = 'miltenyi_gemini_api_key';
const KEY_CLAUDE = 'miltenyi_claude_api_key';

export function getSavedGeminiKey(): string {
  return localStorage.getItem(KEY_GEMINI) || import.meta.env.VITE_GEMINI_API_KEY || '';
}
export function saveGeminiKey(key: string): void {
  localStorage.setItem(KEY_GEMINI, key.trim());
}

export function getSavedClaudeKey(): string {
  return localStorage.getItem(KEY_CLAUDE) || '';
}
export function saveClaudeKey(key: string): void {
  localStorage.setItem(KEY_CLAUDE, key.trim());
}

export function validateEmailMatch(
  email: string,
  firstName: string,
  lastName: string
): { warning: boolean; reason?: string } {
  if (!email || !email.includes('@')) {
    return { warning: true, reason: 'No valid email address detected.' };
  }

  const cleanEmail = email.toLowerCase().trim();
  const cleanFirst = firstName.toLowerCase().trim().replace(/[^a-z]/g, '');
  const cleanLast = lastName.toLowerCase().trim().replace(/[^a-z]/g, '');

  const [localPart, domain] = cleanEmail.split('@');
  if (!domain || !domain.includes('.')) {
    return { warning: true, reason: 'The email address is missing a domain name.' };
  }

  const firstInitial = cleanFirst.length > 0 ? cleanFirst[0] : '';
  const hasLast = cleanLast.length > 2 && localPart.includes(cleanLast);
  const hasFirst = cleanFirst.length > 2 && localPart.includes(cleanFirst);
  const hasInitialAndLast = firstInitial && cleanLast.length > 2 && localPart.includes(firstInitial + cleanLast);

  if (cleanFirst && cleanLast && !hasLast && !hasFirst && !hasInitialAndLast) {
    return {
      warning: true,
      reason: `The email address '${email}' may not match ${firstName} ${lastName}. Please check it.`
    };
  }

  return { warning: false };
}

async function generateFieldCrops(
  imageDataUrl: string,
  boxes: Partial<Record<FieldKey, Box>>
): Promise<Partial<Record<FieldKey, string>>> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve({});
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      const crops: Partial<Record<FieldKey, string>> = {};

      for (const key of FIELD_KEYS) {
        const box = boxes[key];
        if (!box || box.length !== 4 || box.some((n) => typeof n !== 'number')) continue;

        const [ymin, xmin, ymax, xmax] = box;
        const padY = 12;
        const padX = 12;

        const sx = Math.max(0, Math.floor(((xmin - padX) / 1000) * width));
        const sy = Math.max(0, Math.floor(((ymin - padY) / 1000) * height));
        const ex = Math.min(width, Math.ceil(((xmax + padX) / 1000) * width));
        const ey = Math.min(height, Math.ceil(((ymax + padY) / 1000) * height));
        const sw = ex - sx;
        const sh = ey - sy;

        if (sw < 10 || sh < 10) continue;

        try {
          const canvas = document.createElement('canvas');
          canvas.width = sw;
          canvas.height = sh;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          crops[key] = canvas.toDataURL('image/jpeg', 0.85);
        } catch (error) {
          console.warn('Crop failed for', key, error);
        }
      }

      resolve(crops);
    };
    img.src = imageDataUrl;
  });
}

const GEMINI_PROMPT = `You are an expert handwriting transcription model analyzing a photographed contact form (printed labels, handwritten answers).
The photo may be rotated, skewed or taken at an angle. Locate the fields yourself.
Transcribe ONLY the handwritten answers, verbatim. NEVER include the printed labels
(e.g. "First Name", "Email", "University/Institution/Company", "Department", "How can we support you with your research?").
Do NOT paraphrase, correct or invent. Preserve abbreviations (MACS, CAR-T, PBMC, REAfinity, ...) and line breaks in the notes.
If a field is empty or unreadable, return an empty string.
Capture all other legible handwriting that does not clearly belong to one of the named fields in notes, including writing below or outside the notes rectangle and in the form margins. Append it after the notes text in reading order, preserving the original wording and line breaks. Do not duplicate handwriting already assigned to another field or include printed text.
Emails: no spaces, lowercase. Newsletter: true only if the checkbox is clearly ticked.
For every field also return in "boxes" the tight bounding box of the HANDWRITTEN answer only (not the printed label), as [ymin, xmin, ymax, xmax] on a 0-1000 scale relative to the photo. For notes, include any extra handwriting assigned to notes.
In confidence_flags list individual words you are unsure about (confidence 0-1).`;

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    first_name: { type: 'STRING' },
    last_name: { type: 'STRING' },
    email: { type: 'STRING' },
    institute: { type: 'STRING' },
    department: { type: 'STRING' },
    notes: { type: 'STRING' },
    newsletter_opt_in: { type: 'BOOLEAN' },
    boxes: {
      type: 'OBJECT',
      properties: Object.fromEntries(
        ['first_name', 'last_name', 'email', 'institute', 'department', 'notes'].map((k) => [
          k,
          { type: 'ARRAY', items: { type: 'INTEGER' } }
        ])
      )
    },
    confidence_flags: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          field: { type: 'STRING' },
          word: { type: 'STRING' },
          confidence: { type: 'NUMBER' },
          reason: { type: 'STRING' }
        },
        required: ['field', 'word', 'confidence']
      }
    }
  },
  required: ['first_name', 'last_name', 'email', 'institute', 'department', 'notes', 'newsletter_opt_in']
};

type OcrAttemptResult = { data?: Extracted; error?: string };

async function extractWithGemini(
  base64Image: string,
  apiKey: string
): Promise<OcrAttemptResult> {
  const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
  const models = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: GEMINI_PROMPT },
                    { inline_data: { mime_type: 'image/jpeg', data: cleanBase64 } }
                  ]
                }
              ],
              generationConfig: {
                response_mime_type: 'application/json',
                response_schema: GEMINI_SCHEMA,
                temperature: 0,
                thinkingConfig: { thinkingBudget: 0 }
              }
            }),
            signal: AbortSignal.timeout(25000)
          }
        );

        if (!res.ok) {
          const body = await res.json().catch(() => null);
          const message = `Gemini ${res.status}: ${body?.error?.message || res.statusText}`;
          if (res.status === 401 || res.status === 403) return { error: message };
          if (res.status === 404) break;
          if (res.status === 400) {
            if ((res as any).bodyUsed === false) {
              // handled by re-trying after dropping thinkingConfig if needed
            }
            break;
          }
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
          continue;
        }

        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          break;
        }

        const parsed = JSON.parse(text.trim());
        return {
          data: {
            first_name: parsed.first_name || '',
            last_name: parsed.last_name || '',
            email: parsed.email || '',
            institute: parsed.institute || '',
            department: parsed.department || '',
            notes: parsed.notes || '',
            newsletter_opt_in: !!parsed.newsletter_opt_in,
            confidence_flags: parsed.confidence_flags || [],
            boxes: parsed.boxes || {}
          }
        };
      } catch (err) {
        console.warn('Gemini OCR failed', err);
      }
    }
  }

  return { error: 'Gemini extraction failed' };
}

async function extractWithClaude(
  base64Image: string,
  apiKey: string
): Promise<OcrAttemptResult> {
  const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
  const models = ['claude-sonnet-5-5', 'claude-haiku-4-5-20251001'];

  const schema = {
    type: 'object',
    properties: {
      first_name: { type: 'string' },
      last_name: { type: 'string' },
      email: { type: 'string' },
      institute: { type: 'string' },
      department: { type: 'string' },
      notes: { type: 'string' },
      newsletter_opt_in: { type: 'boolean' },
      boxes: {
        type: 'object',
        properties: Object.fromEntries(
          FIELD_KEYS.map((k) => [k, { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4 }])
        )
      },
      confidence_flags: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            field: { type: 'string' },
            word: { type: 'string' },
            confidence: { type: 'number' },
            reason: { type: 'string' }
          },
          required: ['field', 'word', 'confidence']
        }
      }
    },
    required: ['first_name', 'last_name', 'email', 'institute', 'department', 'notes', 'newsletter_opt_in']
  };

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify({
            model,
            max_tokens: 2048,
            temperature: 0,
            tool_choice: { type: 'tool', name: 'record_form' },
            tools: [
              {
                name: 'record_form',
                description: 'Record the transcribed contact form',
                input_schema: schema
              }
            ],
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: cleanBase64 } },
                  { type: 'text', text: GEMINI_PROMPT }
                ]
              }
            ]
          }),
          signal: AbortSignal.timeout(40000)
        });

        if (!res.ok) {
          const body = await res.json().catch(() => null);
          const message = `Claude ${res.status}: ${body?.error?.message || res.statusText}`;
          if (res.status === 401 || res.status === 403) return { error: message };
          if (res.status === 404 || res.status === 400) break;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
          continue;
        }

        const data = await res.json();
        const parsed = data?.content?.find((c: { type: string }) => c.type === 'tool_use')?.input;
        if (!parsed) {
          break;
        }

        return {
          data: {
            first_name: parsed.first_name || '',
            last_name: parsed.last_name || '',
            email: parsed.email || '',
            institute: parsed.institute || '',
            department: parsed.department || '',
            notes: parsed.notes || '',
            newsletter_opt_in: !!parsed.newsletter_opt_in,
            confidence_flags: parsed.confidence_flags || [],
            boxes: parsed.boxes || {}
          }
        };
      } catch (err) {
        console.warn('Claude OCR failed', err);
      }
    }
  }

  return { error: 'Claude extraction failed' };
}

const OCR_FUNCTION_NAME = import.meta.env.VITE_OCR_FUNCTION_NAME || 'scan-form';

async function extractWithAzure(base64Image: string, mode: 'form' | 'notes' | 'poster' = 'form'): Promise<OcrAttemptResult> {
  const retryDelays = [500, 1000, 2000];
  let lastError = 'Azure request failed.';

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) return { error: `Azure: unable to read sign-in session (${error.message}).` };
      const accessToken = data.session?.access_token;
      if (!accessToken) return { error: 'Azure: not signed in.' };

      const res = await fetch(`${supabaseUrl}/functions/v1/${OCR_FUNCTION_NAME}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: supabaseAnonKey,
          authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ image: base64Image, mode }),
        signal: AbortSignal.timeout(55000)
      });

      const body = await res.json().catch(() => null);
      if (res.ok && body) {
        return {
          data: {
            first_name: body.first_name || '',
            last_name: body.last_name || '',
            email: body.email || '',
            institute: body.institute || '',
            department: body.department || '',
            notes: body.notes || '',
            newsletter_opt_in: !!body.newsletter_opt_in,
            confidence_flags: body.confidence_flags || [],
            boxes: body.boxes || {}
          }
        };
      }

      lastError = `Azure ${res.status}: ${body?.error || res.statusText || 'Invalid response'}`;
      const isRetryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!isRetryable || attempt === retryDelays.length) return { error: lastError };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = /failed to fetch|networkerror|load failed/i.test(msg)
        ? 'Azure: function could not be reached (it may not be deployed, "Verify JWT" may be enabled, or there may be no internet connection).'
        : `Azure: ${msg}`;
      if (attempt === retryDelays.length) return { error: lastError };
    }

    await new Promise((resolve) => window.setTimeout(resolve, retryDelays[attempt]));
  }

  return { error: lastError };
}

export async function processPosterImage(image: string): Promise<{ title: string; author: string; institute: string }> {
  const resized = await resizeImageForMobile(image, 2560);
  const result = await extractWithAzure(resized, 'poster');
  if (!result.data) throw new Error(result.error || 'Poster analysis failed.');
  const { notes, first_name, institute } = result.data;
  if (typeof notes !== 'string' || typeof first_name !== 'string' || typeof institute !== 'string') {
    throw new Error('Poster analysis returned an invalid response.');
  }
  const poster = { title: notes.trim(), author: first_name.trim(), institute: institute.trim() };
  if (!poster.author && !poster.institute) {
    throw new Error('The last author and their institute could not be identified. Try a clearer photo.');
  }
  return poster;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const LABEL_PREFIXES: Record<string, RegExp> = {
  first_name: /^\s*first\s*name\s*\*?\s*[:\-]?\s*/i,
  last_name: /^\s*last\s*name\s*\*?\s*[:\-]?\s*/i,
  email: /^\s*e-?mail\s*\*?\s*[:\-]?\s*/i,
  institute: /^\s*(university\s*\/?\s*institution\s*\/?\s*company|university|institution|company)\s*[:\-]?\s*/i,
  department: /^\s*department\s*[:\-]?\s*/i,
  notes: /^\s*how can we support you with your research\s*\??\s*/i
};

function sanitizeExtracted(extracted: Extracted): Extracted {
  const out = { ...extracted };

  for (const key of Object.keys(LABEL_PREFIXES) as Array<keyof typeof LABEL_PREFIXES>) {
    const k = key as FieldKey;
    out[k] = (out[k] || '').replace(LABEL_PREFIXES[key], '').trim();
  }

  if (!EMAIL_RE.test(out.email)) {
    for (const k of ['notes', 'institute', 'department', 'first_name', 'last_name'] as const) {
      const match = out[k].match(EMAIL_RE);
      if (match) {
        out.email = match[0];
        out[k] = out[k].replace(match[0], '').trim();
        break;
      }
    }
  }

  return out;
}
function getOcrAttempts(imageDataUrl: string): Array<() => Promise<OcrAttemptResult>> {
  const attempts: Array<() => Promise<OcrAttemptResult>> = [];
  const claudeKey = getSavedClaudeKey();
  const geminiKey = getSavedGeminiKey();

  if (ENGINES.azure) attempts.push(() => extractWithAzure(imageDataUrl));
  if (ENGINES.claude && claudeKey) attempts.push(() => extractWithClaude(imageDataUrl, claudeKey));
  if (ENGINES.gemini && geminiKey) attempts.push(() => extractWithGemini(imageDataUrl, geminiKey));

  return attempts;
}

async function extractLeadFromImage(
  rawImageDataUrl: string,
  userId: string
): Promise<{
  extracted: Extracted;
  ocrSuggestions: Partial<Record<FieldKey, string>>;
  engineError?: string;
  imageDataUrl: string;
}> {
  const safeImageDataUrl = await resizeImageForMobile(rawImageDataUrl, 1536);
  const attempts = getOcrAttempts(safeImageDataUrl);
  const errors: string[] = [];

  let extracted: Extracted = {
    first_name: '',
    last_name: '',
    email: '',
    institute: '',
    department: '',
    notes: '',
    newsletter_opt_in: false,
    confidence_flags: [],
    boxes: {}
  };

  for (const attempt of attempts) {
    const result = await attempt();
    if (result.data) {
      extracted = result.data;
      break;
    }
    if (result.error) {
      errors.push(result.error);
    }
  }

  const engineError =
    attempts.length === 0
      ? 'No recognition engine is available. Enter the fields manually.'
      : errors.length > 0
        ? `Automatic form recognition failed (${errors.join(' | ')}). Enter the fields manually.`
        : undefined;

  const suggested = sanitizeExtracted(extracted);
  suggested.email = suggested.email.replace(/\s+/g, '').toLowerCase();
  let normalized = suggested;
  try {
    normalized = {
      ...suggested,
      ...await applyPersonalOcrCorrections(userId, suggested)
    };
  } catch (error) {
    console.error('Could not load OCR corrections:', error);
    errors.push(`Learned vocabulary could not be loaded: ${error instanceof Error ? error.message : String(error)}`);
  }

  return {
    extracted: normalized,
    ocrSuggestions: {
      first_name: suggested.first_name,
      last_name: suggested.last_name,
      email: suggested.email,
      institute: suggested.institute,
      department: suggested.department,
      notes: suggested.notes
    },
    engineError: engineError || (errors.length > 0
      ? `Learned vocabulary could not be applied. Review the recognized text. ${errors.join(' | ')}`
      : undefined),
    imageDataUrl: safeImageDataUrl
  };
}

export async function processFormImage(
  rawImageDataUrl: string,
  campaignId: string,
  collectedBy: string,
  userId = ''
): Promise<Lead> {
  const { extracted, ocrSuggestions, engineError, imageDataUrl } = await extractLeadFromImage(rawImageDataUrl, userId);
  const emailCheck = engineError
    ? { warning: true, reason: engineError }
    : validateEmailMatch(extracted.email, extracted.first_name, extracted.last_name);

  const crops = await generateFieldCrops(imageDataUrl, extracted.boxes);
  const crmMatch = matchCrmAccount(extracted.institute, extracted.department);

  return {
    id: crypto.randomUUID(),
    campaign_id: campaignId,
    collected_by: collectedBy,
    first_name: extracted.first_name,
    last_name: extracted.last_name,
    email: extracted.email,
    institute: extracted.institute,
    department: extracted.department,
    notes: extracted.notes,
    newsletter_opt_in: extracted.newsletter_opt_in,
    account_id: crmMatch?.account.id,
    matched_account_level: crmMatch?.matchLevel || null,
    email_warning: emailCheck.warning,
    email_warning_reason: emailCheck.reason,
    confidence_flags: extracted.confidence_flags,
    ocr_suggestions: ocrSuggestions,
    field_crops: crops,
    image_url: imageDataUrl,
    status: 'draft',
    synced_to_cloud: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

export async function processNoteImages(
  images: string[],
  userId: string,
  onProgress: (completed: number, total: number) => void
): Promise<string> {
  if (images.length === 0) throw new Error('Add at least one page to scan.');
  const pages: string[] = [];
  for (let index = 0; index < images.length; index += 1) {
    const image = await resizeImageForMobile(images[index], 1536);
    const result = await extractWithAzure(image, 'notes');
    if (!result.data) {
      throw new Error(`Page ${index + 1} could not be transcribed: ${result.error || 'No result returned.'}`);
    }
    if (!result.data.notes.trim()) {
      throw new Error(`No handwriting was recognized on page ${index + 1}. Replace or remove that page and try again.`);
    }
    pages.push(result.data.notes.trim());
    onProgress(index + 1, images.length);
  }
  const rawNotes = pages.join('\n\n');
  const corrected = await applyPersonalOcrCorrections(userId, {
    first_name: '', last_name: '', email: '', institute: '', department: '', notes: rawNotes
  });
  return corrected.notes;
}
