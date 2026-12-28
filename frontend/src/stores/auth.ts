import { create } from 'zustand';

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  username: string | null;
  isAuthenticated: boolean;
  login: (token: string, username: string, refresh?: string) => void;
  logout: () => void;
}

// 仅存内存，不落 localStorage（XSS 无法窃取长期 refresh token；刷新页面需重新登录）
export const useAuthStore = create<AuthState>()((set, get) => ({
  token: null,
  refreshToken: null,
  username: null,
  isAuthenticated: false,
  login: (token, username, refresh = '') => set({
    token,
    refreshToken: refresh || null,
    username,
    isAuthenticated: true,
  }),
  logout: () => {
    const { token, refreshToken } = get();
    if (refreshToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      }).catch(() => {});
    }
    set({ token: null, refreshToken: null, username: null, isAuthenticated: false });
  },
}));

