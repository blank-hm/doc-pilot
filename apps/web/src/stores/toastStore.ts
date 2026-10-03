import { create } from "zustand";

export type ToastType = "error" | "success" | "info";

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: { type: ToastType; title: string; message?: string; duration?: number }) => string;
  dismiss: (id: string) => void;
}

const DEFAULT_DURATION: Record<ToastType, number> = {
  error: 8000,
  success: 4000,
  info: 4000,
};

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: ({ type, title, message, duration }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const ttl = duration ?? DEFAULT_DURATION[type];
    set((state) => ({ toasts: [...state.toasts, { id, type, title, message, duration: ttl }] }));
    if (ttl > 0) {
      setTimeout(() => get().dismiss(id), ttl);
    }
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

/** 可在 React 组件之外使用的命令式辅助方法。 */
export const toast = {
  error: (title: string, message?: string) =>
    useToastStore.getState().push({ type: "error", title, message }),
  success: (title: string, message?: string) =>
    useToastStore.getState().push({ type: "success", title, message }),
  info: (title: string, message?: string) =>
    useToastStore.getState().push({ type: "info", title, message }),
};
