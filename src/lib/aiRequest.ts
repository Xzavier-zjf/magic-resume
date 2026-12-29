import {
  useAIConfigStore
} from "@/store/useAIConfigStore";
import { resolveAIRequest } from "@/lib/aiRequestCore";

export { resolveAIRequest };
export type { ResolvedAIRequest } from "@/lib/aiRequestCore";

export const getSelectedAIRequest = () =>
  resolveAIRequest(useAIConfigStore.getState());
