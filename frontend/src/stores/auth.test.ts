import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './auth';

describe('auth store', () => {
  beforeEach(() => {
    useAuthStore.setState({ token: null, refreshToken: null, username: null, isAuthenticated: false });
    vi.unstubAllGlobals();
  });

  it('starts unauthenticated', () => {
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('login stores token, refresh token and username', () => {
    useAuthStore.getState().login('tok-123', 'erik', 'ref-456');
    const s = useAuthStore.getState();
    expect(s.token).toBe('tok-123');
    expect(s.refreshToken).toBe('ref-456');
    expect(s.username).toBe('erik');
    expect(s.isAuthenticated).toBe(true);
  });

  it('logout revokes refresh token and clears the session', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.getState().login('tok', 'erik', 'ref-1');
    useAuthStore.getState().logout();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().username).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/auth/logout');
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ refresh_token: 'ref-1' });
  });

  it('does not persist credentials to localStorage', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem, removeItem: vi.fn() });
    useAuthStore.getState().login('tok', 'erik', 'ref');
    expect(setItem).not.toHaveBeenCalled();
  });
});
