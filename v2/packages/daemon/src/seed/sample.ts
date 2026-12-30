import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";
import { loadSettings, saveSettings } from "../settings.js";

export function storeIsEmpty(store: JobStore): boolean {
  return Object.values(store.counts()).every((count) => count === 0);
}

export function seedSample(store: JobStore): void {
  if (!storeIsEmpty(store)) {
    throw new Error("Sample data can only be loaded into an empty database");
  }
  const settings = loadSettings(store);
  const sampleName = settings.displayName.trim() || "Alex Carter";
  const sampleRoles =
    settings.targetRoles.trim() || "Security Architect, Principal Security Architect";
  if (!settings.displayName.trim() || !settings.targetRoles.trim()) {
    saveSettings(store, {
      ...settings,
      displayName: sampleName,
      targetRoles: sampleRoles,
    });
  }
  if (store.listCvVariants().length === 0) {
    store.upsertCvVariant({
      name: "Security Architecture CV",
      roleType: "architect",
      filename: "Security Architecture CV.pdf",
      text: "Alex Carter. 12+ years cybersecurity architecture. Multi-cloud security governance across AWS and Azure. Zero Trust, IAM, threat modeling. Executive stakeholder communication.",
      fallback: true,
    });
  }
  const profile = store.getProfile();
  store.setProfile({
    display_name: profile.display_name?.trim() || sampleName,
    cv_filename: profile.cv_filename?.trim() || "Security Architecture CV.pdf",
    cv_text:
      profile.cv_text?.trim() ||
      "Alex Carter. 12+ years cybersecurity architecture. Multi-cloud security governance across AWS and Azure. Zero Trust, IAM, threat modeling. Executive stakeholder communication.",
    criteria_json:
      profile.criteria_json && profile.criteria_json !== "{}"
        ? profile.criteria_json
        : JSON.stringify({
            roles: sampleRoles,
            locations: "Dubai, UAE; Remote",
          }),
  });

  const northwind = store.upsertCompany({
    id: "co_northwind",
    name: "Northwind Security",
    hq: "Dubai, UAE",
    market: "Cybersecurity",
    tier: 1,
  });
  store.upsertCompany({
    id: "co_nexus",
    name: "Nexus Cyber",
    hq: "Remote (UAE)",
    market: "Cybersecurity",
  });
  store.upsertCompany({
    id: "co_apex",
    name: "Apex Global",
    hq: "Dubai, UAE",
    market: "Cybersecurity",
  });
  store.upsertCompany({
    id: "co_oasis",
    name: "Oasis Tech",
    hq: "Dubai, UAE",
    market: "Cybersecurity",
  });
  store.upsertCompany({
    id: "co_aegis",
    name: "Aegis Networks",
    hq: "Dubai, UAE",
    market: "Cybersecurity",
  });
  store.upsertCompany({
    id: "co_helios",
    name: "Helios Data",
    hq: "Abu Dhabi, UAE",
    market: "Cybersecurity",
  });

  store.upsertRole({
    id: "role_northwind_psa",
    company_id: northwind.id,
    company_name: "Northwind Security",
    title: "Principal Security Architect",
    location: "Dubai / Hybrid",
    work_mode: "Hybrid",
    source: "company careers page",
    job_url: "https://example.com/jobs/northwind-psa",
    status: "proposed",
    cv_match: 0.91,
    role_fit: 0.92,
    found_date: "2026-12-28",
    live: 1,
    rationale: "Strong fit",
    description:
      "Lead security architecture for a hybrid Dubai team. Cloud security, Zero Trust, IAM, and executive communication.",
    fit_json: JSON.stringify({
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
    }),
  });
  store.upsertRole({
    id: "role_nexus_sse",
    company_name: "Nexus Cyber",
    title: "Senior Security Engineer",
    location: "Remote (UAE)",
    work_mode: "Remote",
    status: "proposed",
    cv_match: 0.86,
    source: "LinkedIn",
  });
  store.upsertRole({
    id: "role_apex_lsa",
    company_name: "Apex Global",
    title: "Lead Security Architect",
    location: "Dubai / On-site",
    work_mode: "On-site",
    status: "proposed",
    cv_match: 0.78,
  });
  store.upsertRole({
    id: "role_oasis_dos",
    company_name: "Oasis Tech",
    title: "Director of Security",
    location: "Dubai / Hybrid",
    work_mode: "Hybrid",
    status: "proposed",
    cv_match: 0.72,
  });

  store.upsertContact({
    id: "contact_sarah",
    name: "Sarah Chen",
    company: "Aegis Networks",
    role: "Recruiter",
    email: "sarah.chen@aegis.example",
  });

  store.upsertApplication({
    id: "app_northwind",
    company_name: "Northwind Security",
    role_title: "Principal Security Architect",
    kind: "application",
    status: "Interview",
    next_action: "Panel interview",
    next_action_date: "2026-12-31",
    location: "Dubai, UAE",
  });
  store.upsertApplication({
    id: "app_aegis",
    company_name: "Aegis Networks",
    role_title: "Principal Security Architect",
    kind: "application",
    status: "Screening",
    next_action: "Follow up on availability",
    contact: "sarah.chen@aegis.example",
  });

  store.upsertTask({
    id: "task_followup_aegis",
    due_date: "2026-12-30",
    type: "followup",
    who: "Aegis Networks",
    related_id: "app_aegis",
    status: "open",
    detail: "Recruiter asked about availability",
  });
  store.upsertTask({
    id: "task_panel",
    due_date: "2026-12-31",
    type: "prep",
    who: "Northwind Security",
    related_id: "app_northwind",
    status: "open",
    detail: "Prepare for Thursday's panel interview",
  });
  store.upsertTask({
    id: "task_helios",
    due_date: "2027-01-01",
    type: "followup",
    who: "Helios Data",
    status: "open",
    detail: "Send CV for the Helios Data referral",
  });

  store.insertApproval({
    id: "appr_aegis",
    kind: "message",
    status: "pending",
    created_at: nowIso(),
    related_id: "app_aegis",
    channel: "gmail",
    recipient: "sarah.chen@aegis.example",
    subject: "Follow-up: Principal Security Architect",
    body: "Hi Sarah,\n\nThank you for reaching out about the Principal Security Architect role. I would be happy to speak on Tuesday or Wednesday afternoon.\n\nBest regards,\nAlex Carter",
    attachment: "Security Architecture CV.pdf",
    summary: "Follow-up to Sarah Chen at Aegis Networks",
    payload_json: null,
    decided_at: null,
  });
  store.insertApproval({
    id: "appr_northwind_apply",
    kind: "apply",
    status: "pending",
    created_at: nowIso(),
    related_id: "role_northwind_psa",
    channel: "careers",
    recipient: "Northwind Security",
    subject: "Principal Security Architect",
    body: "Draft application for Principal Security Architect. CV: Security Architecture CV.pdf",
    attachment: "Security Architecture CV.pdf",
    summary: "Job application · Northwind Security · Principal Security Architect",
    payload_json: null,
    decided_at: null,
  });
  store.insertApproval({
    id: "appr_helios",
    kind: "message",
    status: "approved",
    created_at: nowIso(),
    related_id: "task_helios",
    channel: "gmail",
    recipient: "referral@helios.example",
    subject: "Helios Data referral",
    body: "Draft saved.",
    attachment: "Security Architecture CV.pdf",
    summary: "Helios Data referral",
    payload_json: null,
    decided_at: nowIso(),
  });
  store.insertApproval({
    id: "appr_apex",
    kind: "message",
    status: "dismissed",
    created_at: nowIso(),
    related_id: null,
    channel: "gmail",
    recipient: "apex@example.com",
    subject: "Apex Global follow-up",
    body: "Dismissed.",
    attachment: null,
    summary: "Apex Global follow-up",
    payload_json: null,
    decided_at: nowIso(),
  });

  store.insertRun({
    id: "run_morning",
    started_at: "2026-12-30T03:12:00.000Z",
    finished_at: "2026-12-30T03:12:40.000Z",
    status: "ok",
    receipt_json: JSON.stringify({
      channels: [
        { id: "gmail", label: "Gmail", detail: "6 job-related messages" },
        { id: "calendar", label: "Calendar", detail: "1 interview event" },
        { id: "whatsapp", label: "WhatsApp", detail: "0 new job messages" },
        { id: "linkedin", label: "LinkedIn", detail: "2 job conversations" },
      ],
      sent: 0,
      note: "Unread chats were not opened. Private conversations were not saved.",
    }),
  });

  store.setSetting(
    "lastBrief",
    JSON.stringify({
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
    }),
  );
}
