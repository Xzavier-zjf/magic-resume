import type { BasicInfo, ResumeData } from "./types";
import {
  blankResumeState,
  blankResumeStateEn,
  initialResumeState,
  initialResumeStateEn
} from "./initialResumeData";
import {
  CURRENT_SCHEMA_VERSION,
  ResumeDataSchema,
  TEMPLATE_IDS
} from "./schema";

export type ResumeLocale = "zh" | "en";

export interface CreateResumeOptions {
  id?: string;
  title?: string;
  locale?: ResumeLocale;
  templateId?: string;
  basic?: Partial<BasicInfo>;
  now?: Date;
}

export const createEntryId = () => globalThis.crypto.randomUUID();

export const isKnownTemplate = (templateId: string) =>
  (TEMPLATE_IDS as readonly string[]).includes(templateId);

export const createBlankResume = (
  options: CreateResumeOptions = {}
): ResumeData => {
  const locale = options.locale === "en" ? "en" : "zh";
  const id = options.id ?? createEntryId();
  const templateId = options.templateId ?? "classic";
  if (!isKnownTemplate(templateId)) {
    throw new Error(`Unknown template: ${templateId}`);
  }

  const now = (options.now ?? new Date()).toISOString();
  const blank = locale === "en" ? blankResumeStateEn : blankResumeState;
  const templateDefaults =
    locale === "en" ? initialResumeStateEn : initialResumeState;
  const defaultTitle =
    locale === "en" ? `New Resume ${id.slice(0, 6)}` : `新建简历 ${id.slice(0, 6)}`;

  const candidate = {
    ...structuredClone(blank),
    id,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 0,
    title: options.title?.trim() || defaultTitle,
    templateId,
    createdAt: now,
    updatedAt: now,
    // A blank document keeps the standard sections so that newly written
    // experience/education/project items are visible without extra setup.
    menuSections: structuredClone(templateDefaults.menuSections),
    basic: {
      ...blank.basic,
      ...(options.basic ?? {}),
      photo: options.basic?.photo ?? blank.basic.photo,
      photoConfig: {
        ...blank.basic.photoConfig,
        ...(options.basic?.photoConfig ?? {})
      },
      icons: { ...blank.basic.icons, ...(options.basic?.icons ?? {}) },
      customFields: options.basic?.customFields ?? blank.basic.customFields
    }
  };

  return ResumeDataSchema.parse(candidate) as ResumeData;
};
