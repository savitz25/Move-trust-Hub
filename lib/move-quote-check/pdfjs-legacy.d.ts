declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export function getDocument(src: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage: (pageNumber: number) => Promise<{
        getTextContent: () => Promise<{ items: unknown[] }>;
      }>;
      cleanup?: () => void;
    }>;
    destroy: () => Promise<void> | void;
  };
  export const GlobalWorkerOptions: { workerSrc: string };
}
