import type { MagicResumeDesktopApi } from "./desktop";

declare global {
  interface Window {
    magicResumeDesktop?: MagicResumeDesktopApi;
    showDirectoryPicker(
      options?: FilePickerOptions
    ): Promise<FileSystemDirectoryHandle>;
  }
}

interface FilePickerOptions {
  multiple?: boolean;
  mode?: "read" | "readwrite";
}

export {};
