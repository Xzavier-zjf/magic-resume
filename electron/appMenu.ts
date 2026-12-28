import electron from "electron";
import type { MenuItemConstructorOptions } from "electron";

const { Menu } = electron as typeof import("electron");

export type AppLocale = "zh" | "en";

const labels = {
  zh: {
    file: "文件",
    quit: "退出",
    edit: "编辑",
    undo: "撤销",
    redo: "重做",
    cut: "剪切",
    copy: "复制",
    paste: "粘贴",
    delete: "删除",
    selectAll: "全选",
    view: "视图",
    zoomIn: "放大",
    zoomOut: "缩小",
    resetZoom: "实际大小",
    fullscreen: "切换全屏",
    window: "窗口",
    minimize: "最小化",
    close: "关闭"
  },
  en: {
    file: "File",
    quit: "Exit",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    delete: "Delete",
    selectAll: "Select all",
    view: "View",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    resetZoom: "Actual size",
    fullscreen: "Toggle full screen",
    window: "Window",
    minimize: "Minimize",
    close: "Close"
  }
} as const;

export const localeForMenu = (value: string | undefined | null): AppLocale =>
  value?.toLowerCase().startsWith("zh") ? "zh" : "en";

export const applyApplicationMenu = (locale: AppLocale) => {
  const t = labels[locale];
  const template: MenuItemConstructorOptions[] = [
    {
      label: t.file,
      submenu: [{ role: "quit", label: t.quit }]
    },
    {
      label: t.edit,
      submenu: [
        { role: "undo", label: t.undo },
        { role: "redo", label: t.redo },
        { type: "separator" },
        { role: "cut", label: t.cut },
        { role: "copy", label: t.copy },
        { role: "paste", label: t.paste },
        { role: "delete", label: t.delete },
        { type: "separator" },
        { role: "selectAll", label: t.selectAll }
      ]
    },
    {
      label: t.view,
      submenu: [
        { role: "zoomIn", label: t.zoomIn },
        { role: "zoomOut", label: t.zoomOut },
        { role: "resetZoom", label: t.resetZoom },
        { type: "separator" },
        { role: "togglefullscreen", label: t.fullscreen }
      ]
    },
    {
      label: t.window,
      submenu: [
        { role: "minimize", label: t.minimize },
        { role: "close", label: t.close }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};
