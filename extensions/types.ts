export type CandidateKind = "tool" | "extension";
export type Scope = "project" | "global";

export type Evidence = {
  session_id: string;
  timestamp: string;
  snippet: string;
  confidence: number;
};

export type Candidate = {
  id: string;
  kind: CandidateKind;
  summary: string;
  evidence: Evidence[];
  cumulative_confidence: number;
  status: "weak" | "graduated" | "rejected";
  evidence_hash: string;
  last_synthesis_error?: string;
  rejected_reason?: string;
};

export type AdvisorVerdict = {
  verdict: "APPROVE" | "REVISE" | "REJECT";
  reasons: string[];
  suggested_diff?: string;
  full_report: string;
};

export type Proposal = {
  id: string;
  candidate: Candidate;
  name: string;
  kind: CandidateKind;
  scope: Scope;
  code: string;
  test_scaffold?: string;
  rationale: string;
  advisor_verdict?: AdvisorVerdict;
  generated_at: string;
};

export type ApprovedEntry = {
  name: string;
  id: string;
  approved_at: string;
  source_candidate_id: string;
};

export type ApprovedManifest = {
  tools: ApprovedEntry[];
  extensions: ApprovedEntry[];
};

export type ProjectsIndex = Record<string, {
  last_seen_iso: string;
  approved_tool_names: string[];
}>;

export type SynthesizerOutput = {
  candidates_updated: Array<{
    id: string;
    evidence_added: Evidence;
    summary: string;
  }>;
  candidates_new: Array<{
    id: string;
    kind: CandidateKind;
    summary: string;
    evidence: Evidence[];
  }>;
  graduations: Array<{
    candidate_id: string;
    name: string;
    kind: CandidateKind;
    code: string;
    rationale: string;
    test_scaffold?: string;
  }>;
};
