export function parseJsonField<T>(json: string | null | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

interface RawProject {
  tagsJson: string;
  [key: string]: unknown;
}

interface RawDataset {
  columnMappingJson?: string | null;
  profileDataJson?: string | null;
  [key: string]: unknown;
}

interface RawRun {
  datasetIdsJson: string;
  frameworksJson: string;
  segmentAxesJson: string;
  [key: string]: unknown;
}

interface RawResponse {
  attributesJson?: string | null;
  [key: string]: unknown;
}

interface RawInsight {
  editHistoryJson?: string | null;
  evidences?: unknown[];
  [key: string]: unknown;
}

export function normalizeProject(p: RawProject) {
  const { tagsJson, ...rest } = p;
  return {
    ...rest,
    tags: parseJsonField<string[]>(tagsJson, []),
  };
}

export function normalizeDataset(d: RawDataset) {
  const { columnMappingJson, profileDataJson, ...rest } = d;
  return {
    ...rest,
    columnMapping: parseJsonField(columnMappingJson, null),
    profileData: parseJsonField(profileDataJson, null),
  };
}

export function normalizeRun(r: RawRun) {
  const { datasetIdsJson, frameworksJson, segmentAxesJson, ...rest } = r;
  return {
    ...rest,
    datasetIds: parseJsonField<string[]>(datasetIdsJson, []),
    frameworks: parseJsonField<string[]>(frameworksJson, []),
    segmentAxes: parseJsonField<string[]>(segmentAxesJson, []),
  };
}

export function normalizeResponse(r: RawResponse) {
  const { attributesJson, ...rest } = r;
  return {
    ...rest,
    attributes: parseJsonField<Record<string, string>>(attributesJson, {}),
  };
}

export function normalizeInsight(ins: RawInsight) {
  const { editHistoryJson, ...rest } = ins;
  return {
    ...rest,
    editHistory: parseJsonField(editHistoryJson, []),
  };
}
