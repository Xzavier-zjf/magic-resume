import { create } from "zustand";

export type GenerateDraftField =
  | "company"
  | "targetRole"
  | "jobDescription"
  | "notes";

interface GenerateDraftState {
  company: string;
  targetRole: string;
  jobDescription: string;
  notes: string;
  baseResumeId: string;
  setField: (field: GenerateDraftField, value: string) => void;
  applyFields: (values: Partial<Record<GenerateDraftField, string>>) => void;
  setBaseResumeId: (id: string) => void;
  resetFields: () => void;
}

/**
 * In-memory draft so navigating to AI settings or another dashboard page and
 * back does not discard a pasted job description. It is intentionally not
 * persisted: screenshots and job descriptions are cleared when the app closes.
 */
export const useGenerateDraftStore = create<GenerateDraftState>((set) => ({
  company: "",
  targetRole: "",
  jobDescription: "",
  notes: "",
  baseResumeId: "",
  setField: (field, value) => set({ [field]: value } as Partial<GenerateDraftState>),
  applyFields: (values) => set(values as Partial<GenerateDraftState>),
  setBaseResumeId: (baseResumeId) => set({ baseResumeId }),
  resetFields: () =>
    set({
      company: "",
      targetRole: "",
      jobDescription: "",
      notes: "",
    }),
}));
