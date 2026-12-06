/** Public response contracts consumed by advisor.js. Values are Core-owned. */
export type AdvisorFarm = {
  farmId: string;
  name: string;
  role: "viewer";
};

export type AdvisorFarmDirectory = { farms: AdvisorFarm[] };

export type AdvisorHistoryRecord = {
  recordId: string;
  type: string;
  category?: string | null;
  title?: string | null;
  summary?: string | null;
  notes?: string | null;
  occurredAt?: string | null;
  createdAt?: string | null;
  fieldName?: string | null;
  animalName?: string | null;
};

export type AdvisorHistoryResponse = {
  records: AdvisorHistoryRecord[];
  nextCursor: string | null;
};

export type AdvisorEvidence = {
  evidenceId: string;
  fileName?: string | null;
  kind?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  capturedAt?: string | null;
  location?: { latitude: number; longitude: number } | null;
  /** Relative path on the Core origin; never an object-store URL. */
  downloadPath: string;
};

export type AdvisorRecordResponse = {
  record: AdvisorHistoryRecord & {
    location?: { latitude: number; longitude: number } | null;
    structuredRecord?: Record<string, unknown> | null;
  };
  evidence: AdvisorEvidence[];
};

export type AdvisorSharedReport = {
  reportId: string;
  title?: string | null;
  periodLabel?: string | null;
  sharedAt?: string | null;
  fileName?: string | null;
  /** Relative path on the Core origin, checked against current sharing. */
  downloadPath: string;
};

export type AdvisorReportsResponse = { reports: AdvisorSharedReport[] };

export type InvitationLookupResponse = {
  invitation: {
    id: string;
    farmId: string;
    /** A human-readable farm name should be added by Core when available. */
    farmName?: string;
    role: "manager" | "viewer";
    roleLabel: string;
    invitedEmail: string;
    expiresAt: string;
  };
  /** Informational only; Core acceptance is authoritative. */
  emailMatches?: boolean;
};

export type InvitationAcceptRequest = { token: string };
