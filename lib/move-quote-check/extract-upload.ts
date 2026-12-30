/**
 * Phase 5 — client-side estimate file text extraction.
 * No LLM findings. Text is passed to deterministic paste-parse prefills.
 *
 * Strategy:
 * - .txt / plain text: direct read
 * - PDF: local text operators, including FlateDecode. No upload and no external OCR.
 * - Images: optional best-effort browser OCR via dynamic CDN Tesseract when available;
 *   otherwise low-confidence fallback to guided mode
 */

import {
  parseEstimatePasteText,
  type PasteParseResult,
} from '@/lib/move-quote-check/paste-parse';

export const UPLOAD_MAX_BYTES = 8 * 1024 * 1024; // 8 MB
export const UPLOAD_ACCEPT =
  'application/pdf,image/png,image/jpeg,image/jpg,image/webp,text/plain';

export type UploadExtractQuality = 'high' | 'medium' | 'low' | 'failed';

export type UploadExtractResult = {
  ok: boolean;
  quality: UploadExtractQuality;
  method: 'text' | 'pdf_text' | 'image_ocr' | 'none';
  text: string;
  message: string;
  fileName: string;
  /** Parsed suggestions when quality is usable */
  parse: PasteParseResult | null;
};

/** One byte per character. TextDecoder('latin1') is windows-1252 and corrupts 0x80–0x9F. */
function bytesToBinaryString(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function decodeLatin1(buf: ArrayBuffer): string {
  return bytesToBinaryString(new Uint8Array(buf));
}

/** Unescape basic PDF literal string escapes. */
function unescapePdfString(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\(\d{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

const FLATE_HEAD =
  /\/Filter\s*(?:\/FlateDecode|\[\s*\/FlateDecode\s*\])[\s\S]{0,600}?stream\r?\n/g;
const MAX_FLATE_SCAN = 24;
const MAX_FLATE_STREAMS = 8;
const MAX_FLATE_BYTES = 1_000_000;
const MAX_INFLATED_BYTES = 2_000_000;

type FlateSpan = { dict: string; start: number; end: number };

function decodePdfBytes(text: string): string {
  if (text.length >= 2 && text.charCodeAt(0) === 0xfe && text.charCodeAt(1) === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < text.length; i += 2) {
      out += String.fromCharCode((text.charCodeAt(i) << 8) | text.charCodeAt(i + 1));
    }
    return out.trim();
  }
  return text.trim();
}

function decodePdfLiteral(inner: string): string {
  return decodePdfBytes(unescapePdfString(inner));
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, '');
  if (clean.length < 2) return '';
  const bytes: number[] = [];
  const even = clean.length - (clean.length % 2);
  for (let i = 0; i < even; i += 2) bytes.push(parseInt(clean.slice(i, i + 2), 16));
  return decodePdfBytes(String.fromCharCode(...bytes));
}

function acceptPdfChunk(text: string): boolean {
  return text.length >= 2 && /[A-Za-z0-9$]/.test(text);
}

/** Text-showing operators only. Compressed bytes are not scraped as words. */
function collectPdfOperators(raw: string): string[] {
  const chunks: string[] = [];
  const literalRe = /\((?:\\.|[^\\)]){2,400}\)\s*(?:Tj|')/g;
  let match: RegExpExecArray | null;
  while ((match = literalRe.exec(raw)) !== null) {
    const inner = match[0].replace(/\)\s*(?:Tj|')\s*$/, '').slice(1);
    const text = decodePdfLiteral(inner);
    if (acceptPdfChunk(text)) chunks.push(text);
  }

  const hexRe = /<([0-9A-Fa-f\s]{4,800})>\s*(?:Tj|')/g;
  while ((match = hexRe.exec(raw)) !== null) {
    const text = decodePdfHex(match[1]);
    if (acceptPdfChunk(text)) chunks.push(text);
  }

  const tjArrayRe = /\[((?:[^\[\]]|\([^\)]*\)){2,1200})\]\s*TJ/g;
  while ((match = tjArrayRe.exec(raw)) !== null) {
    const parts: string[] = [];
    const pieceRe = /\((?:\\.|[^\\)])*\)|<([0-9A-Fa-f\s]*)>/g;
    let piece: RegExpExecArray | null;
    while ((piece = pieceRe.exec(match[1])) !== null) {
      parts.push(
        piece[0].startsWith('(')
          ? decodePdfLiteral(piece[0].slice(1, -1))
          : decodePdfHex(piece[1] ?? '')
      );
    }
    const line = parts.join('').trim();
    if (line.length >= 2) chunks.push(line);
  }
  return chunks;
}

function joinPdfChunks(chunks: string[]): string {
  const out: string[] = [];
  for (const chunk of chunks) {
    if (out[out.length - 1] === chunk) continue;
    out.push(chunk);
  }
  // Separate text operators stay on one line when the PDF has no newline.
  // Escaped newlines inside a string are kept for the label parser.
  return preserveExtractedLineBreaks(out.join(' '));
}

function flateSpans(raw: string): FlateSpan[] {
  const spans: FlateSpan[] = [];
  const re = new RegExp(FLATE_HEAD.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const start = match.index + match[0].length;
    const marker = raw.indexOf('endstream', start);
    if (marker < start) break;
    let end = marker;
    if (raw.slice(end - 2, end) === '\r\n') end -= 2;
    else if (raw[end - 1] === '\n' || raw[end - 1] === '\r') end -= 1;
    if (end - start > 0 && end - start <= MAX_FLATE_BYTES && spans.length < MAX_FLATE_SCAN) {
      let dictStart = match.index;
      const objAt = raw.lastIndexOf('obj', match.index);
      if (objAt >= 0 && match.index - objAt <= 1500) dictStart = objAt;
      spans.push({ dict: raw.slice(dictStart, start), start, end });
    }
    re.lastIndex = marker + 'endstream'.length;
  }
  return spans;
}

function flateStreamIsImage(dict: string): boolean {
  return /\/(?:Subtype\s*\/Image|DCTDecode|JPXDecode|CCITTFaxDecode|Predictor\s*(?:[2-9]|1[0-5])\b)/.test(
    dict
  );
}

/** Font programs and metadata are compressed too. They are not estimate text. */
function flateStreamSkip(dict: string): boolean {
  if (flateStreamIsImage(dict)) return true;
  return /\/(?:Subtype\s*\/(?:Type1C|CIDFontType0C|CIDFontType2|OpenType|TrueType|Type1|Font)|FontFile\d?|Subtype\s*\/XML|Type\s*\/Metadata)\b/.test(
    dict
  );
}

async function inflateOne(
  bytes: Uint8Array,
  format: 'deflate' | 'deflate-raw'
): Promise<Uint8Array | null> {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    const inflated = new Uint8Array(await new Response(stream).arrayBuffer());
    if (inflated.length === 0 || inflated.length > MAX_INFLATED_BYTES) return null;
    return inflated;
  } catch {
    return null;
  }
}

async function inflateFlate(payload: string): Promise<string | null> {
  if (typeof DecompressionStream !== 'function' || payload.length < 2) return null;
  const bytes = new Uint8Array(payload.length);
  for (let i = 0; i < payload.length; i++) bytes[i] = payload.charCodeAt(i) & 0xff;
  for (const format of ['deflate', 'deflate-raw'] as const) {
    const inflated = await inflateOne(bytes, format);
    if (!inflated) continue;
    const text = bytesToBinaryString(inflated);
    if (collectPdfOperators(text).length > 0) return text;
  }
  return null;
}

/**
 * Harvest text operators from a PDF binary.
 * Uncompressed literals and hex strings are read here. FlateDecode streams
 * are read by extractPdfText. Compressed bytes are never treated as words.
 */
export function extractTextFromPdfBinary(buf: ArrayBuffer): string {
  return joinPdfChunks(collectPdfOperators(decodeLatin1(buf)));
}

/**
 * Local PDF text, including standard FlateDecode streams.
 * Nothing is uploaded. A stream that does not inflate into text operators is ignored.
 */
export async function extractPdfText(buf: ArrayBuffer): Promise<string> {
  const raw = decodeLatin1(buf);
  const spans = flateSpans(raw).filter((span) => !flateStreamSkip(span.dict));
  let visible = raw;
  if (spans.length > 0) {
    const chars = raw.split('');
    for (const span of spans) {
      for (let i = span.start; i < span.end; i++) chars[i] = ' ';
    }
    visible = chars.join('');
  }
  const chunks = collectPdfOperators(visible);
  let inflatedCount = 0;
  for (const span of spans) {
    if (inflatedCount >= MAX_FLATE_STREAMS) break;
    inflatedCount += 1;
    const inflated = await inflateFlate(raw.slice(span.start, span.end));
    if (!inflated) continue;
    chunks.push(...collectPdfOperators(inflated));
  }
  return joinPdfChunks(chunks);
}

/** Letters and words, not a long run of decoded noise. */
export function extractedTextIsReadable(text: string): boolean {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return false;
  const letters = trimmed.match(/[A-Za-z]/g)?.length ?? 0;
  if (letters < 8 || letters / trimmed.length < 0.2) return false;
  return (trimmed.match(/\b[A-Za-z]{2,}\b/g) ?? []).length >= 2;
}

/** Keep line breaks. Collapse spaces and tabs on each line. */
export function preserveExtractedLineBreaks(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Flatten extraction when a caller already has one line, or a test compares that form. */
export function collapseExtractedLines(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function qualityFromText(text: string, suggestionCount: number): UploadExtractQuality {
  if (!extractedTextIsReadable(text)) return 'failed';
  if (suggestionCount === 0) return 'low';
  if (text.length < 80 && suggestionCount < 2) return 'low';
  if (suggestionCount >= 3 || text.length >= 400) return 'high';
  if (suggestionCount >= 1 || text.length >= 120) return 'medium';
  return 'low';
}

async function extractFromImage(file: File): Promise<{ text: string; method: 'image_ocr' | 'none' }> {
  // Best-effort: dynamic Tesseract from CDN (no package install required).
  // If CDN/network fails, return empty for guided fallback.
  try {
    type TesseractMod = {
      recognize: (
        image: File | Blob | string,
        lang: string,
        opts?: { logger?: (m: unknown) => void }
      ) => Promise<{ data: { text: string } }>;
    };
    // webpackIgnore / native dynamic import of ESM CDN
    const mod = (await import(
      /* webpackIgnore: true */
      'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js'
    )) as TesseractMod | { default: TesseractMod };
    const Tesseract = 'recognize' in mod ? mod : (mod as { default: TesseractMod }).default;
    const result = await Tesseract.recognize(file, 'eng');
    const text = preserveExtractedLineBreaks(result?.data?.text ?? '');
    if (text.length >= 20) return { text, method: 'image_ocr' };
  } catch {
    /* CDN blocked or OCR failed */
  }
  return { text: '', method: 'none' };
}

/**
 * Extract text from an uploaded estimate file and run deterministic field scan.
 * Does not persist the file.
 */
export async function extractEstimateFromFile(file: File): Promise<UploadExtractResult> {
  const fileName = file.name || 'upload';

  if (file.size <= 0) {
    return {
      ok: false,
      quality: 'failed',
      method: 'none',
      text: '',
      message: 'Empty file. Try another upload or continue with guided questions.',
      fileName,
      parse: null,
    };
  }
  if (file.size > UPLOAD_MAX_BYTES) {
    return {
      ok: false,
      quality: 'failed',
      method: 'none',
      text: '',
      message: `File is too large (max ${Math.round(UPLOAD_MAX_BYTES / (1024 * 1024))} MB). Try a smaller PDF or paste text.`,
      fileName,
      parse: null,
    };
  }

  const type = (file.type || '').toLowerCase();
  const lowerName = fileName.toLowerCase();

  try {
    // Plain text
    if (type === 'text/plain' || lowerName.endsWith('.txt')) {
      const text = (await file.text()).trim();
      const parse = parseEstimatePasteText(text);
      const quality = qualityFromText(text, parse.suggestions.length);
      return finalize(text, 'text', quality, fileName, parse);
    }

    // PDF
    if (type === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const buf = await file.arrayBuffer();
      const text = await extractPdfText(buf);
      const parse = parseEstimatePasteText(text || ' ');
      const quality = qualityFromText(text, parse.suggestions.length);
      if (quality === 'failed' || quality === 'low') {
        return {
          ok: false,
          quality: quality === 'failed' ? 'failed' : 'low',
          method: 'pdf_text',
          text,
          message:
            quality === 'failed'
              ? 'We couldn’t read enough text from this PDF (it may be a scanned image). Continue with the guided questions, or paste selectable text from the PDF.'
              : 'We only found limited text in this PDF. Please confirm every field — or continue with the guided questions.',
          fileName,
          parse: parse.suggestions.length ? parse : null,
        };
      }
      return finalize(text, 'pdf_text', quality, fileName, parse);
    }

    // Images
    if (
      type.startsWith('image/') ||
      /\.(png|jpe?g|webp)$/i.test(lowerName)
    ) {
      const { text, method } = await extractFromImage(file);
      if (!text || method === 'none') {
        return {
          ok: false,
          quality: 'low',
          method: 'none',
          text: '',
          message:
            'We couldn’t OCR this image reliably. Continue with the guided questions, or paste text from the estimate if available.',
          fileName,
          parse: null,
        };
      }
      const parse = parseEstimatePasteText(text);
      const quality = qualityFromText(text, parse.suggestions.length);
      if (quality === 'failed' || quality === 'low') {
        return {
          ok: false,
          quality: 'low',
          method: 'image_ocr',
          text,
          message:
            'Image OCR found little reliable text. Continue with the guided questions and confirm any suggestions carefully.',
          fileName,
          parse: parse.suggestions.length ? parse : null,
        };
      }
      return finalize(text, 'image_ocr', quality, fileName, parse);
    }

    return {
      ok: false,
      quality: 'failed',
      method: 'none',
      text: '',
      message: 'Unsupported file type. Upload PDF, PNG, JPG, WEBP, or paste text.',
      fileName,
      parse: null,
    };
  } catch {
    return {
      ok: false,
      quality: 'failed',
      method: 'none',
      text: '',
      message: 'Upload processing failed. Continue with the guided questions.',
      fileName,
      parse: null,
    };
  }
}

function finalize(
  text: string,
  method: UploadExtractResult['method'],
  quality: UploadExtractQuality,
  fileName: string,
  parse: PasteParseResult
): UploadExtractResult {
  const usable = quality === 'high' || quality === 'medium';
  return {
    ok: usable,
    quality,
    method,
    text,
    message: usable
      ? `Extracted text via ${method.replace('_', ' ')}. Review suggested fields before continuing — extraction is not a legal review.`
      : 'We couldn’t read enough reliably. Continue with the guided questions.',
    fileName,
    parse: parse.suggestions.length ? parse : null,
  };
}
