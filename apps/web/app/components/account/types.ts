export type AccountGenerationState = {
  revision: number;
  status: string;
  lastSuccessPage: number;
  errorReason?: string | null;
};

export type AccountOrderRow = {
  id: string;
  title: string | null;
  status: string;
  occasion: string;
  styleId: string;
  productKind: "PRINT" | "DIGITAL" | null;
  pageCount: number | null;
  currentStep: string | null;
  updatedAt: string;
  generation?: AccountGenerationState | null;
  coverUrl?: string | null;
  pageUrls?: string[];
  pdfUrl?: string | null;
};

export type AccountPreview = {
  status: "not_started" | "queued" | "cover" | "page" | "ready" | "error";
  stale?: boolean;
  provider?: "test" | "live";
  coverUrl: string | null;
  pageUrl: string | null;
};


