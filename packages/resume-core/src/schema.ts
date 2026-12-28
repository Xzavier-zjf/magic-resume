import { z } from "zod";
import { DEFAULT_CONFIG } from "./types";

export const CURRENT_SCHEMA_VERSION = 1;

const photoConfigSchema = z
  .object({
    width: z.number().default(DEFAULT_CONFIG.width),
    height: z.number().default(DEFAULT_CONFIG.height),
    aspectRatio: z
      .enum(["1:1", "4:3", "3:4", "16:9", "custom"])
      .default(DEFAULT_CONFIG.aspectRatio),
    borderRadius: z
      .enum(["none", "medium", "full", "custom"])
      .default(DEFAULT_CONFIG.borderRadius),
    customBorderRadius: z
      .number()
      .default(DEFAULT_CONFIG.customBorderRadius),
    visible: z.boolean().default(true)
  })
  .catchall(z.unknown());

const basicFieldSchema = z
  .object({
    id: z.string().min(1),
    key: z.string(),
    label: z.string().default(""),
    type: z.enum(["date", "textarea", "text", "editor"]).optional(),
    visible: z.boolean().default(true),
    custom: z.boolean().optional()
  })
  .catchall(z.unknown());

const customFieldSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().default(""),
    value: z.string().default(""),
    icon: z.string().optional(),
    visible: z.boolean().optional(),
    custom: z.boolean().optional(),
    displayLabel: z.boolean().optional()
  })
  .catchall(z.unknown());

export const BasicInfoSchema = z
  .object({
    birthDate: z.string().default(""),
    name: z.string().default(""),
    title: z.string().default(""),
    email: z.string().default(""),
    phone: z.string().default(""),
    location: z.string().default(""),
    icons: z.record(z.string(), z.string()).default({}),
    employementStatus: z.string().default(""),
    photo: z.string().default(""),
    photoConfig: photoConfigSchema.default(() => ({
      width: DEFAULT_CONFIG.width,
      height: DEFAULT_CONFIG.height,
      aspectRatio: DEFAULT_CONFIG.aspectRatio,
      borderRadius: DEFAULT_CONFIG.borderRadius,
      customBorderRadius: DEFAULT_CONFIG.customBorderRadius,
      visible: DEFAULT_CONFIG.visible ?? true
    })),
    fieldOrder: z.array(basicFieldSchema).optional(),
    customFields: z.array(customFieldSchema).default([]),
    githubKey: z.string().default(""),
    githubUseName: z.string().default(""),
    githubContributionsVisible: z.boolean().default(false),
    layout: z.enum(["left", "center", "right"]).optional()
  })
  .catchall(z.unknown());

export const EducationSchema = z
  .object({
    id: z.string().min(1),
    school: z.string().default(""),
    major: z.string().default(""),
    degree: z.string().default(""),
    startDate: z.string().default(""),
    endDate: z.string().default(""),
    gpa: z.string().optional(),
    description: z.string().optional(),
    visible: z.boolean().default(true)
  })
  .catchall(z.unknown());

export const ExperienceSchema = z
  .object({
    id: z.string().min(1),
    company: z.string().default(""),
    position: z.string().default(""),
    date: z.string().default(""),
    details: z.string().default(""),
    visible: z.boolean().default(true)
  })
  .catchall(z.unknown());

export const ProjectSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().default(""),
    role: z.string().default(""),
    date: z.string().default(""),
    description: z.string().default(""),
    visible: z.boolean().default(true),
    link: z.string().optional(),
    linkLabel: z.string().optional(),
    linkVisible: z.boolean().optional()
  })
  .catchall(z.unknown());

export const CertificateSchema = z
  .object({
    id: z.string().min(1),
    url: z.string().default(""),
    width: z.number().default(100)
  })
  .catchall(z.unknown());

export const CustomItemSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().default(""),
    subtitle: z.string().default(""),
    dateRange: z.string().default(""),
    description: z.string().default(""),
    visible: z.boolean().default(true)
  })
  .catchall(z.unknown());

export const MenuSectionSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().default(""),
    icon: z.string().default(""),
    enabled: z.boolean().default(true),
    order: z.number().default(0)
  })
  .catchall(z.unknown());

export const GlobalSettingsSchema = z
  .object({
    themeColor: z.string().optional(),
    fontFamily: z.string().optional(),
    baseFontSize: z.number().optional(),
    pagePadding: z.number().optional(),
    paragraphSpacing: z.number().optional(),
    lineHeight: z.number().optional(),
    sectionSpacing: z.number().optional(),
    headerSize: z.number().optional(),
    subheaderSize: z.number().optional(),
    useIconMode: z.boolean().optional(),
    centerSubtitle: z.boolean().optional(),
    flexibleHeaderLayout: z.boolean().optional(),
    autoOnePage: z.boolean().optional(),
    skillLayout: z.enum(["single", "columns"]).optional()
  })
  .catchall(z.unknown());

export const ResumeDataSchema = z
  .object({
    id: z.string().min(1),
    schemaVersion: z.number().int().positive().default(CURRENT_SCHEMA_VERSION),
    revision: z.number().int().nonnegative().default(0),
    title: z.string().default(""),
    versionName: z.string().optional(),
    targetRole: z.string().optional(),
    sourceResumeId: z.string().optional(),
    jobDescription: z.string().optional(),
    analysisHistory: z.array(z.unknown()).optional(),
    createdAt: z.string().default(""),
    updatedAt: z.string().default(""),
    templateId: z.string().nullable().optional().default("classic"),
    basic: BasicInfoSchema.default(() => ({
      birthDate: "",
      name: "",
      title: "",
      email: "",
      phone: "",
      location: "",
      icons: {},
      employementStatus: "",
      photo: "",
      photoConfig: {
        width: DEFAULT_CONFIG.width,
        height: DEFAULT_CONFIG.height,
        aspectRatio: DEFAULT_CONFIG.aspectRatio,
        borderRadius: DEFAULT_CONFIG.borderRadius,
        customBorderRadius: DEFAULT_CONFIG.customBorderRadius,
        visible: DEFAULT_CONFIG.visible ?? true
      },
      customFields: [],
      githubKey: "",
      githubUseName: "",
      githubContributionsVisible: false
    })),
    education: z.array(EducationSchema).default([]),
    experience: z.array(ExperienceSchema).default([]),
    projects: z.array(ProjectSchema).default([]),
    certificates: z.array(CertificateSchema).default([]),
    customData: z.record(z.string(), z.array(CustomItemSchema)).default({}),
    skillContent: z.string().default(""),
    selfEvaluationContent: z.string().default(""),
    activeSection: z.string().default("basic"),
    draggingProjectId: z.string().nullable().optional().default(null),
    menuSections: z.array(MenuSectionSchema).default([]),
    globalSettings: GlobalSettingsSchema.default({})
  })
  .catchall(z.unknown());

export const TemplateCatalog = [
  {
    id: "classic",
    name: "经典模板",
    nameEn: "Classic",
    description: "传统简约的简历布局，适合大多数求职场景"
  },
  {
    id: "modern",
    name: "两栏布局",
    nameEn: "Modern",
    description: "经典两栏，突出个人特色"
  },
  {
    id: "left-right",
    name: "模块标题背景色",
    nameEn: "Left Right",
    description: "模块标题背景鲜明，突出美观特色"
  },
  {
    id: "timeline",
    name: "时间线风格",
    nameEn: "Timeline",
    description: "时间线布局，突出经历的时间顺序"
  },
  {
    id: "minimalist",
    name: "极简模板",
    nameEn: "Minimalist",
    description: "大面积留白，干净纯粹的排版风格"
  },
  {
    id: "elegant",
    name: "优雅模板",
    nameEn: "Elegant",
    description: "居中标题单列设计，具有高级感的分隔线"
  },
  {
    id: "creative",
    name: "创意模板",
    nameEn: "Creative",
    description: "视觉错落设计，灵动活泼展现个性"
  },
  {
    id: "editorial",
    name: "Editorial",
    nameEn: "Editorial",
    description: "高端画报风模板，大号衬线体与窄体无衬线结合"
  },
  {
    id: "swiss",
    name: "瑞士美学",
    nameEn: "Swiss",
    description: "包豪斯国际排版，超粗字重对比与几何色块"
  }
] as const;

export const TEMPLATE_IDS = TemplateCatalog.map((template) => template.id);

export type ResumeDataInput = z.input<typeof ResumeDataSchema>;
