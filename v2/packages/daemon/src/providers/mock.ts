import type {
  ModelProvider,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
} from "./types.js";

const CV_FIT = {
  matchPercent: 91,
  verdict: "Strong fit",
  breakdown: [
    { label: "Cloud Security", detail: "AWS, Azure, Zero Trust and IAM", score: 94 },
    { label: "Architecture", detail: "Security architecture and threat modeling", score: 92 },
    { label: "Leadership", detail: "Team leadership and stakeholder alignment", score: 88 },
    { label: "Location", detail: "Dubai hybrid role matches your preferences", score: 100 },
  ],
  strengths: [
    "12+ years of cybersecurity architecture experience.",
    "Led multi-cloud security governance.",
    "Experience presenting to executive stakeholders.",
  ],
  gaps: [
    "The employer prefers an additional cloud security certification.",
    "Two office days per week in Dubai.",
  ],
  recommendedCv: "Security Architecture CV",
  recommendedCvReason: "Best match for this role's architecture and cloud requirements.",
  duplicateNote: "No duplicate found",
};

const BRIEF = {
  headline: "Today — Morning Brief",
  summary: "The few things that need you today. Everything else is being tracked.",
  needsYou: [
    {
      id: "need_followup",
      title: "Follow up with Aegis Networks",
      detail: "The recruiter asked about your availability. A reply is ready for review.",
      kind: "followup",
      priority: "high",
      actionLabel: "Review Draft",
      relatedId: "appr_aegis",
    },
    {
      id: "need_role",
      title: "Review Principal Security Architect role",
      detail: "Northwind Security · Dubai / Hybrid · Found on the company careers page",
      kind: "role",
      priority: "normal",
      actionLabel: "View Details",
      relatedId: "role_northwind_psa",
    },
    {
      id: "need_interview",
      title: "Prepare for Thursday's panel interview",
      detail: "Northwind Security · Thursday, 11:30 AM Dubai time · 4 interviewers",
      kind: "interview",
      priority: "normal",
      actionLabel: "View Preparation",
      relatedId: "task_panel",
    },
  ],
  comingUp: [
    { when: "Today", title: "Follow up with Aegis Networks" },
    { when: "Thursday, 11:30 AM", title: "Northwind Security panel interview" },
    { when: "Friday", title: "Send CV for the Helios Data referral" },
  ],
};

export class MockProvider implements ModelProvider {
  readonly id = "mock" as const;

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    return {
      text: JSON.stringify({ ok: true, echo: request.user.slice(0, 80) }),
      provider: this.id,
      model: request.model,
    };
  }

  async completeStructured<T>(request: StructuredRequest<T>): Promise<T> {
    const payload = request.schemaName === "morningBrief" ? BRIEF : CV_FIT;
    return request.schema.parse(payload);
  }
}
