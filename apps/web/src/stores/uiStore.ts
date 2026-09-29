import { create } from "zustand";

interface UiState {
  /** Logs & observability drawer visibility (triggered from the nav rail). */
  logsOpen: boolean;
  setLogsOpen: (open: boolean) => void;
  /** Create-knowledge-base dialog visibility (opened from switcher or welcome CTA). */
  kbCreateOpen: boolean;
  setKbCreateOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  logsOpen: false,
  setLogsOpen: (logsOpen) => set({ logsOpen }),
  kbCreateOpen: false,
  setKbCreateOpen: (kbCreateOpen) => set({ kbCreateOpen }),
}));
