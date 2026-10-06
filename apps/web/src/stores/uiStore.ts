import { create } from "zustand";

interface UiState {
  /** 日志与可观测性抽屉的可见性（由导航栏触发）。 */
  logsOpen: boolean;
  setLogsOpen: (open: boolean) => void;
  /** 创建知识库对话框的可见性（由切换器或欢迎页 CTA 打开）。 */
  kbCreateOpen: boolean;
  setKbCreateOpen: (open: boolean) => void;
  /** 登录/注册对话框的可见性 */
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  logsOpen: false,
  setLogsOpen: (logsOpen) => set({ logsOpen }),
  kbCreateOpen: false,
  setKbCreateOpen: (kbCreateOpen) => set({ kbCreateOpen }),
  authOpen: false,
  setAuthOpen: (authOpen) => set({ authOpen }),
}));
