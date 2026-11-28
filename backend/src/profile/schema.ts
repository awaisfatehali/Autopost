import { z } from "zod";

const httpUrl = z.string().trim().max(2000).refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.username.length === 0 && url.hostname.length > 0;
  } catch {
    return false;
  }
}, "Enter an http or https URL.");

const lines = (max: number, item: number) =>
  z.array(z.string().trim().min(1).max(item)).max(max);

export const socialPlatforms = ["facebook", "instagram", "linkedin", "youtube", "x", "tiktok", "other"] as const;

export const profileFields = z.object({
  businessName: z.string().trim().min(1).max(120),
  brandColors: z.object({
    primary: z.string().trim().regex(/^#([0-9a-fA-F]{6})$/, "Use a color like #0f1b2d."),
    secondary: z.string().trim().regex(/^#([0-9a-fA-F]{6})$/, "Use a color like #0f1b2d."),
  }),
  services: lines(40, 160),
  locations: lines(40, 160),
  serviceAreas: lines(40, 160),
  targetCustomers: z.string().trim().max(1000),
  toneOfVoice: z.string().trim().max(1000),
  allowedFacts: lines(40, 400),
  topicsToAvoid: lines(40, 200),
  competitorUrls: z.array(httpUrl).max(20),
  sourceUrls: z.array(httpUrl).max(20),
  callToAction: z.string().trim().max(300),
  disclaimers: z.string().trim().max(2000),
  socialHandles: z.array(z.object({
    platform: z.enum(socialPlatforms),
    handle: z.string().trim().min(1).max(80),
    profileUrl: httpUrl,
  })).max(10),
}).strict();

export const targetFields = z.object({
  siteUrl: httpUrl,
  repoOwner: z.string().trim().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/, "Enter the GitHub owner."),
  repoName: z.string().trim().regex(/^[A-Za-z0-9._-]{1,100}$/, "Enter the repository name."),
  defaultBranch: z.string().trim().regex(/^[A-Za-z0-9._/-]{1,120}$/, "Enter the default branch."),
  contentRoot: z.string().trim().max(200).refine((value) => value.length === 0 || (!value.startsWith("/") && !value.includes("..") && !value.includes("\\")), "Enter a folder inside the repository, or leave it blank."),
  installationId: z.string().trim().refine((value) => value.length === 0 || /^\d{1,20}$/.test(value), "Enter the GitHub installation id, or leave it blank."),
}).strict();

export const createProfileBody = profileFields.merge(targetFields);

export type ProfileFields = z.infer<typeof profileFields>;
export type TargetFields = z.infer<typeof targetFields>;

export function hostOf(siteUrl: string): string | null {
  try {
    return new URL(siteUrl).host.toLowerCase();
  } catch {
    return null;
  }
}

const fieldLabels: Record<string, string> = {
  businessName: "Business name",
  "brandColors.primary": "Primary color",
  "brandColors.secondary": "Secondary color",
  services: "Services",
  locations: "Locations",
  serviceAreas: "Service areas",
  targetCustomers: "Target customers",
  toneOfVoice: "Tone of voice",
  allowedFacts: "Facts the AI may claim",
  topicsToAvoid: "Topics to avoid",
  competitorUrls: "Competitor URLs",
  sourceUrls: "Source URLs",
  callToAction: "Main call to action",
  disclaimers: "Required disclaimers",
  socialHandles: "Social handles",
  profileUrl: "Profile URL",
  handle: "Handle",
  platform: "Platform",
  siteUrl: "Site URL",
  repoOwner: "Repository owner",
  repoName: "Repository name",
  defaultBranch: "Default branch",
  contentRoot: "Content root",
  installationId: "Installation id",
};

export function issuesOf(error: z.ZodError): { field: string; message: string }[] {
  return error.issues.map((issue) => ({
    field: issue.path.join(".") || "form",
    message: issue.message,
  }));
}

export function validationFailure(error: z.ZodError): { message: string; fieldErrors: Record<string, string> } {
  const issues = issuesOf(error);
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    if (fieldErrors[issue.field] === undefined) {
      fieldErrors[issue.field] = issue.message;
    }
  }
  const lines = [...new Set(issues.map((issue) => `${labelOf(issue.field)}: ${issue.message}`))];
  let message = lines[0] ?? "Check the highlighted fields.";
  for (const extra of lines.slice(1)) {
    const next = `${message} ${extra}`;
    if (next.length > 240) {
      break;
    }
    message = next;
  }
  return { message, fieldErrors };
}

function labelOf(field: string): string {
  const named = fieldLabels[field];
  if (named !== undefined) {
    return named;
  }
  const parts = field.split(".");
  const tail = parts[parts.length - 1] ?? field;
  const tailLabel = fieldLabels[tail];
  if (tailLabel !== undefined) {
    return tailLabel;
  }
  return fieldLabels[parts[0] ?? field] ?? "A field";
}
