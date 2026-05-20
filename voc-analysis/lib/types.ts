export interface Evidence {
  id: string;
  isCounterEvidence: boolean;
  sentence: {
    id: string;
    text: string;
    response: { respondentId?: string; attributes?: Record<string, string>; score?: number };
  };
}

export interface Insight {
  id: string;
  framework: string;
  category: string;
  title: string;
  body: string;
  editedBody?: string;
  mentionCount: number;
  totalCount: number;
  confidence: "high" | "medium" | "low";
  confidenceReason?: string;
  soWhat?: string;
  nowWhatShort?: string;
  nowWhatMedium?: string;
  nowWhatHypothesis?: string;
  intensity?: number;
  frequency?: number;
  evidences: Evidence[];
}

export interface Cluster {
  id: string;
  title: string;
  summary?: string;
  mentionCount: number;
  children: Cluster[];
  members: {
    sentence: {
      id: string;
      text: string;
      response: { respondentId?: string; attributes?: unknown };
    };
  }[];
}
