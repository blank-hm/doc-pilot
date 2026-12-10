import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthUser } from "@doc-pilot/shared";
import { apiClient } from "@/lib/api-client";

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;

  // 操作
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      isLoading: false,

      login: async (email: string, password: string) => {
        set({ isLoading: true });
        try {
          const res = await apiClient.login(email, password);
          const { token, user } = res.data;
          localStorage.setItem("auth_token", token);
          set({ user, token, isLoading: false });
        } catch (err) {
          set({ isLoading: false });
          throw err;
        }
      },

      register: async (email: string, password: string, name: string) => {
        set({ isLoading: true });
        try {
          const res = await apiClient.register(email, password, name);
          const { token, user } = res.data;
          localStorage.setItem("auth_token", token);
          set({ user, token, isLoading: false });
        } catch (err) {
          set({ isLoading: false });
          throw err;
        }
      },

      logout: () => {
        localStorage.removeItem("auth_token");
        set({ user: null, token: null });
      },

      checkAuth: async () => {
        const token = localStorage.getItem("auth_token");
        if (!token) {
          set({ user: null, token: null });
          return;
        }
        try {
          const res = await apiClient.getMe();
          set({ user: res.data, token });
        } catch {
          localStorage.removeItem("auth_token");
          set({ user: null, token: null });
        }
      },
    }),
    {
      name: "auth-storage",
      // 只持久化 token，user 通过 checkAuth 恢复
      partialize: (state) => ({ token: state.token }),
    }
  )
);

// 任意请求返回 401 时（由 api-client 的 handleUnauthorized 派发），统一登出，
// 页面会回退到登录页。
if (typeof window !== "undefined") {
  window.addEventListener("auth:unauthorized", () => {
    useAuthStore.getState().logout();
  });
}
