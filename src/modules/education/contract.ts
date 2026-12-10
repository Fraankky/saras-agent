import type { MemberContext } from "../households/contract.js";

export interface Evidence {
  documentId: string;
  version: string;
  section: string;
  title: string;
  publisher: string;
  body: string;
}

export interface Citation {
  documentId: string;
  version: string;
  section: string;
}

export interface KnowledgeStore {
  search(terms: string[], limit: number): Promise<Evidence[]>;
}

export type EducationKind = "answered" | "refusal" | "no_evidence" | "facility";

export interface EducationHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface EducationInput {
  text: string;
  member?: MemberContext | undefined;
  history?: EducationHistoryMessage[] | undefined;
}

export interface EducationAnswer {
  body: string;
  citations: Citation[];
  kind: EducationKind;
}

export interface EducationService {
  answer(input: EducationInput): Promise<EducationAnswer>;
}
