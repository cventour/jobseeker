import { z } from "zod";

export const ProviderIdSchema = z.enum([
  "anthropic",
  "openai",
  "openai-compatible",
  "ollama",
  "lmstudio",
  "mock",
]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const TaskKindSchema = z.enum(["cvFit", "morningBrief", "draft"]);
export type TaskKind = z.infer<typeof TaskKindSchema>;

export const ModelTierSchema = z.enum(["fast", "strong"]);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const DataCategorySchema = z.enum([
  "cv",
  "role",
  "company",
  "contact",
  "conversation",
  "application",
  "task",
  "calendar",
  "profile",
]);
export type DataCategory = z.infer<typeof DataCategorySchema>;

export const CvFitBreakdownSchema = z.object({
  label: z.string().min(1).max(80),
  detail: z.string().min(1).max(240),
  score: z.number().min(0).max(100),
});

export const CvFitResultSchema = z.object({
  matchPercent: z.number().min(0).max(100),
  verdict: z.string().min(1).max(80),
  breakdown: z.array(CvFitBreakdownSchema).min(1).max(8),
  strengths: z.array(z.string().min(1).max(240)).max(8),
  gaps: z.array(z.string().min(1).max(240)).max(8),
  recommendedCv: z.string().min(1).max(120),
  recommendedCvReason: z.string().min(1).max(240),
  duplicateNote: z.string().max(240).optional(),
});
export type CvFitResult = z.infer<typeof CvFitResultSchema>;

export const MorningBriefItemSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(160),
  detail: z.string().min(1).max(400),
  kind: z.enum(["followup", "role", "interview", "task"]),
  priority: z.enum(["high", "normal"]),
  actionLabel: z.string().min(1).max(40),
  relatedId: z.string().max(80).optional(),
});

export const MorningBriefResultSchema = z.object({
  headline: z.string().min(1).max(160),
  summary: z.string().min(1).max(400),
  needsYou: z.array(MorningBriefItemSchema).max(12),
  comingUp: z
    .array(
      z.object({
        when: z.string().min(1).max(80),
        title: z.string().min(1).max(160),
      }),
    )
    .max(12),
});
export type MorningBriefResult = z.infer<typeof MorningBriefResultSchema>;

export const RoleStatusSchema = z.enum(["proposed", "saved", "dismissed", "applied"]);
export const ApprovalKindSchema = z.enum(["send", "apply", "message"]);
export const ApprovalStatusSchema = z.enum([
  "pending",
  "approved",
  "edited",
  "dismissed",
  "rejected",
]);

export const OutboundRequestSchema = z.object({
  kind: ApprovalKindSchema,
  channel: z.string().min(1).max(40),
  recipient: z.string().min(1).max(200),
  subject: z.string().max(200).optional(),
  body: z.string().min(1).max(20000),
  attachment: z.string().max(200).optional(),
  relatedId: z.string().max(80).optional(),
  summary: z.string().min(1).max(240),
});
export type OutboundRequest = z.infer<typeof OutboundRequestSchema>;

export const ManualRoleSchema = z.object({
  company: z.string().min(1).max(160),
  title: z.string().min(1).max(160),
  location: z.string().max(160).optional(),
  jobUrl: z
    .string()
    .url()
    .max(500)
    .refine((value) => value.startsWith("http://") || value.startsWith("https://"), {
      message: "Job URL must be http or https",
    })
    .optional(),
  source: z.string().max(80).optional(),
  description: z.string().max(20000).optional(),
});

export const SettingsPatchSchema = z.object({
  localOnly: z.boolean().optional(),
  redactPersonalDetails: z.boolean().optional(),
  keepUnreadChatsUnread: z.boolean().optional(),
  ignorePrivateConversations: z.boolean().optional(),
  timezone: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => {
      try {
        Intl.DateTimeFormat("en-US", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Timezone must be a valid IANA name")
    .optional(),
  displayName: z.string().max(80).optional(),
  googleClientId: z.string().max(200).optional(),
  gmailBackfillMonths: z.number().int().min(1).max(120).optional(),
  dailyRunAt: z
    .string()
    .regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, "Daily run time must be HH:MM or empty")
    .optional(),
  jobSearchQuery: z.string().max(200).optional(),
  careersUrls: z.array(z.string().url().max(500)).max(20).optional(),
  linkedinUrls: z.array(z.string().url().max(500)).max(10).optional(),
  whatsappDigestEnabled: z.boolean().optional(),
  whatsappChats: z.array(z.string().max(120)).max(50).optional(),
  whatsappExportDir: z.string().max(500).optional(),
  whatsappConsentAt: z.string().max(40).optional(),
  onboardingComplete: z.boolean().optional(),
  targetRoles: z.string().max(400).optional(),
  cvDefaults: z.record(z.string().max(40), z.string().max(80)).optional(),
  providerRedaction: z
    .object({
      anthropic: z.boolean(),
      openai: z.boolean(),
      "openai-compatible": z.boolean(),
    })
    .partial()
    .optional(),
  taskModels: z
    .object({
      cvFit: z.object({
        provider: ProviderIdSchema,
        model: z.string().min(1).max(120),
        tier: ModelTierSchema,
      }),
      morningBrief: z.object({
        provider: ProviderIdSchema,
        model: z.string().min(1).max(120),
        tier: ModelTierSchema,
      }),
      draft: z.object({
        provider: ProviderIdSchema,
        model: z.string().min(1).max(120),
        tier: ModelTierSchema,
      }),
    })
    .partial()
    .optional(),
  providers: z
    .object({
      anthropic: z
        .object({ enabled: z.boolean(), baseUrl: z.string().url().optional() })
        .optional(),
      openai: z.object({ enabled: z.boolean(), baseUrl: z.string().url().optional() }).optional(),
      "openai-compatible": z
        .object({ enabled: z.boolean(), baseUrl: z.string().url(), local: z.boolean().optional() })
        .optional(),
      ollama: z.object({ enabled: z.boolean(), baseUrl: z.string().url() }).optional(),
      lmstudio: z.object({ enabled: z.boolean(), baseUrl: z.string().url() }).optional(),
    })
    .optional(),
});
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const ProviderKeySchema = z.object({
  provider: ProviderIdSchema,
  apiKey: z.string().min(1).max(2500),
});

export const ApprovalEditSchema = z.object({
  body: z.string().min(1).max(20000),
  subject: z.string().max(200).optional(),
});

export const ImportPathSchema = z.object({
  path: z.string().min(1).max(1000),
});

export const ProfilePatchSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  cvFilename: z.string().min(1).max(200).optional(),
  cvText: z.string().max(100000).optional(),
  title: z.string().max(120).optional(),
  locations: z.string().max(200).optional(),
  workMode: z.enum(["remote", "hybrid", "onsite"]).optional(),
});
