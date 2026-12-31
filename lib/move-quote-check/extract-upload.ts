/**
 * Phase 5 — client-side estimate file text extraction.
 * No LLM findings. Text is passed to deterministic paste-parse prefills.
 *
 * Strategy:
 * - .txt / plain text: direct read
 * - PDF: on-device PDF.js text. No upload, no CDN worker, and no external OCR.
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

/**
 * Uncompressed text operators only. Existing synthetic tests use this path.
 * Product uploads use extractPdfText.
 */
export function extractTextFromPdfBinary(buf: ArrayBuffer): string {
  return joinPdfChunks(collectPdfOperators(decodeLatin1(buf)));
}

const PDF_MAX_PAGES = 12;
const PDF_MAX_OUTPUT_CHARS = 50_000;
const PDF_TIME_LIMIT_MS = 8_000;

type PdfTextItem = { str?: string; hasEOL?: boolean };

type PdfDoc = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
  cleanup?: () => void;
};

type PdfLoadingTask = {
  promise: Promise<PdfDoc>;
  destroy: () => Promise<void> | void;
};

type PdfjsModule = {
  getDocument: (src: Record<string, unknown>) => PdfLoadingTask;
  GlobalWorkerOptions?: { workerSrc: string };
};

async function loadPdfjs(): Promise<PdfjsModule> {
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as PdfjsModule;
}

function pdfBytes(buf: ArrayBuffer): Uint8Array {
  const data = new Uint8Array(buf.byteLength);
  data.set(new Uint8Array(buf));
  return data;
}

/** On-device text. The file stays in this process. A failure returns no text. */
async function readPdfDocument(buf: ArrayBuffer, disableWorker: boolean): Promise<string> {
  const pdfjs = await loadPdfjs();
  if (!disableWorker && pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      '../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  }
  const loadingTask = pdfjs.getDocument({
    data: pdfBytes(buf),
    disableWorker,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true,
    useSystemFonts: false,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      Promise.resolve(loadingTask.destroy()).catch(() => undefined);
      reject(new Error('pdf-time-limit'));
    }, PDF_TIME_LIMIT_MS);
  });
  try {
    const doc = await Promise.race([loadingTask.promise, timeout]);
    const pageCount = Math.min(doc.numPages || 0, PDF_MAX_PAGES);
    const lines: string[] = [];
    let used = 0;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await Promise.race([doc.getPage(pageNumber), timeout]);
      const content = await Promise.race([page.getTextContent(), timeout]);
      let line = '';
      for (const raw of content.items) {
        const item = raw as PdfTextItem;
        if (typeof item?.str !== 'string' || !item.str) continue;
        const next = item.str.slice(0, Math.max(0, PDF_MAX_OUTPUT_CHARS - used));
        if (!next) break;
        line += next;
        used += next.length;
        if (item.hasEOL) line += '\n';
        if (used >= PDF_MAX_OUTPUT_CHARS) break;
      }
      lines.push(line);
      if (used >= PDF_MAX_OUTPUT_CHARS) break;
    }
    if (typeof doc.cleanup === 'function') doc.cleanup();
    return preserveExtractedLineBreaks(lines.join('\n')).slice(0, PDF_MAX_OUTPUT_CHARS);
  } finally {
    if (timer) clearTimeout(timer);
    Promise.resolve(loadingTask.destroy()).catch(() => undefined);
  }
}

/**
 * Product PDF text. PDF.js runs locally. Nothing is uploaded.
 * Unreadable, timed-out, and oversized files return an empty string.
 */
export async function extractPdfText(buf: ArrayBuffer): Promise<string> {
  if (!buf || buf.byteLength === 0 || buf.byteLength > UPLOAD_MAX_BYTES) return '';
  // Node has no browser worker. The browser must not retry on the main thread.
  const disableWorker = typeof window === 'undefined';
  try {
    return await readPdfDocument(buf, disableWorker);
  } catch {
    return '';
  }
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
