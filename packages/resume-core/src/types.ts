export interface PhotoConfig {
  width: number;
  height: number;
  aspectRatio: "1:1" | "4:3" | "3:4" | "16:9" | "custom";
  borderRadius: "none" | "medium" | "full" | "custom";
  customBorderRadius: number;
  visible?: boolean;
}

export const DEFAULT_CONFIG: PhotoConfig = {
  width: 90,
  height: 120,
  aspectRatio: "1:1",
  borderRadius: "none",
  customBorderRadius: 0,
  visible: true,
};

export const getRatioMultiplier = (ratio: PhotoConfig["aspectRatio"]) => {
  switch (ratio) {
    case "4:3":
      return 3 / 4;
    case "3:4":
      return 4 / 3;
    case "16:9":
      return 9 / 16;
    default:
      return 1;
  }
};

export const getBorderRadiusValue = (config?: PhotoConfig) => {
  if (!config) return "0";

  switch (config.borderRadius) {
    case "medium":
      return "0.5rem";
    case "full":
      return "9999px";
    case "custom":
      return `${config.customBorderRadius}px`;
    default:
      return "0";
  }
};

export interface BasicFieldType {
  id: string;
  key: keyof BasicInfo;
  label: string;
  type?: "date" | "textarea" | "text" | "editor";
  visible: boolean;
  custom?: boolean;
}

export interface CustomFieldType {
  id: string;
  label: string;
  value: string;
  icon?: string;
  visible?: boolean;
  custom?: boolean;
  displayLabel?: boolean;
}
export interface BasicInfo {
  birthDate: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  location: string;
  icons: Record<string, string>;
  employementStatus: string;
  photo: string;
  photoConfig: PhotoConfig;
  fieldOrder?: BasicFieldType[];
  customFields: CustomFieldType[];
  githubKey: string;
  githubUseName: string;
  githubContributionsVisible: boolean;
  layout?: "left" | "center" | "right";
}

export interface Education {
  id: string;
  school: string;
  major: string;
  degree: string;
  startDate: string;
  endDate: string;
  gpa?: string;
  description?: string;
  visible?: boolean;
}

export interface Experience {
  id: string;
  company: string;
  position: string;
  date: string;
  details: string;
  visible?: boolean;
}

export interface Skill {
  id: string;
  name: string;
  level: number;
}

export interface Project {
  id: string;
  name: string;
  role: string;
  date: string;
  description: string;
  visible: boolean;
  link?: string;
  linkLabel?: string;
  linkVisible?: boolean;
}

export interface KeywordMatch {
  keyword: string;
  matched: boolean;
  category: "skill" | "role" | "tool" | "quality" | "general";
}

export interface ResumeRewriteSuggestion {
  section: "basic" | "skills" | "experience" | "projects" | "selfEvaluation";
  title: string;
  before?: string;
  after: string;
}

export interface ResumeAnalysis {
  id: string;
  resumeId?: string;
  targetRole: string;
  jobDescription: string;
  createdAt: string;
  overallScore: number;
  keywordScore: number;
  skillScore: number;
  projectScore: number;
  atsScore: number;
  keywords: KeywordMatch[];
  missingKeywords: string[];
  strengths: string[];
  risks: string[];
  suggestions: string[];
  rewrites: ResumeRewriteSuggestion[];
  summary?: string;
  aiEnhanced?: boolean;
  aiError?: string;
}

export type ApplicationStatus =
  | "pending"
  | "applied"
  | "written"
  | "interview"
  | "offer"
  | "rejected"
  | "archived";

export interface ApplicationRecord {
  id: string;
  company: string;
  position: string;
  jobDescription: string;
  status: ApplicationStatus;
  resumeId?: string;
  appliedAt?: string;
  interviewAt?: string;
  notes?: string;
  jobUrl?: string;
  matchScore?: number;
  matchVerdict?: JobMatchVerdict;
  strengths?: string[];
  gaps?: string[];
  greeting?: string;
  followUp?: string;
  selfIntroduction?: string;
  source?: string;
  createdAt: string;
  updatedAt: string;
}

export type JobMatchVerdict = "strong" | "possible" | "weak";

export interface TargetRolePreset {
  id: string;
  labelZh: string;
  labelEn: string;
  valueZh: string;
  valueEn: string;
}

export interface Certificate {
  id: string;
  url: string; // Base64 encoding for the image or direct URL
  width: number; // Width percentage to support flex layouts
}

export type GlobalSettings = {
  themeColor?: string | undefined;
  fontFamily?: string | undefined;
  baseFontSize?: number | undefined;
  pagePadding?: number | undefined;
  paragraphSpacing?: number | undefined;
  lineHeight?: number | undefined;
  sectionSpacing?: number | undefined;
  headerSize?: number | undefined;
  subheaderSize?: number | undefined;
  useIconMode?: boolean | undefined;
  centerSubtitle?: boolean | undefined;
  flexibleHeaderLayout?: boolean | undefined;
  autoOnePage?: boolean | undefined;
  skillLayout?: "single" | "columns" | undefined;
};

export interface ResumeTheme {
  id: string;
  name: string;
  color: string;
}

export interface CustomItem {
  id: string;
  title: string;
  subtitle: string;
  dateRange: string;
  description: string;
  visible: boolean;
}

export const THEME_COLORS = [
  "#000000",
  "#1A1A1A",
  "#333333",
  "#4D4D4D",
  "#666666",
  "#808080",
  "#999999",
  "#0047AB",
  "#8B0000",
  "#FF4500",
  "#4B0082",
  "#2E8B57",
];

export interface MenuSection {
  id: string;
  title: string;
  icon: string;
  enabled: boolean;
  order: number;
}

export interface ResumeData {
  id: string;
  /** Version of the persisted resume document. Older files may omit it. */
  schemaVersion?: number;
  /** Monotonic revision used for optimistic concurrency in local repositories. */
  revision?: number;
  title: string;
  versionName?: string;
  targetRole?: string;
  sourceResumeId?: string;
  jobDescription?: string;
  analysisHistory?: ResumeAnalysis[];
  createdAt: string;
  updatedAt: string;
  templateId: string | null | undefined;
  basic: BasicInfo;
  education: Education[];
  experience: Experience[];
  projects: Project[];
  certificates: Certificate[];
  customData: Record<string, CustomItem[]>;
  skillContent: string;
  selfEvaluationContent: string;
  activeSection: string;
  draggingProjectId: string | null;
  menuSections: MenuSection[];
  globalSettings: GlobalSettings;
}

export interface ResumeStore {
  resumes: ResumeData[];
  currentResumeId: string | null;
  currentResume: ResumeData | null;
  addResume: (resume: Omit<ResumeData, "id">) => void;
  createResumeVersion: (
    sourceResumeId: string,
    options: {
      versionName: string;
      targetRole?: string;
      jobDescription?: string;
    }
  ) => string;
  updateResume: (id: string, data: Partial<ResumeData>) => void;
  updateResumeAnalysis: (resumeId: string, analysis: ResumeAnalysis) => void;
  deleteResume: (id: string) => void;
  setCurrentResume: (id: string) => void;
  updateBasicInfo: (info: Partial<ResumeData["basic"]>) => void;
  addEducation: (education: Omit<ResumeData["education"][0], "id">) => void;
  updateEducation: (
    educationId: string,
    data: Partial<ResumeData["education"][0]>
  ) => void;
  removeEducation: (educationId: string) => void;
  addExperience: (experience: Omit<ResumeData["experience"][0], "id">) => void;
  updateExperience: (
    experienceId: string,
    data: Partial<ResumeData["experience"][0]>
  ) => void;
  removeExperience: (experienceId: string) => void;
  updateSkillContent: (skillContent: string) => void;
  addCertificate: (certificate: Certificate) => void;
  updateCertificate: (id: string, updates: Partial<Certificate>) => void;
  updateCertificatesBatch: (certificates: Certificate[]) => void;
  removeCertificate: (id: string) => void;
}
