import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useToast } from './ToastContext';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [publicSettings, setPublicSettings] = useState(null);
  const [changePassOpen, setChangePassOpen] = useState(false);

  const syncSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      if (data?.authenticated && data.user) {
        setUser(data.user);
        return data.user;
      }
      setUser(null);
      return null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const syncPublicSettings = useCallback(async () => {
    try {
      const data = await apiRequest('/api/settings/public');
      if (data?.success) setPublicSettings(data);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    syncSession();
    syncPublicSettings();
  }, [syncSession, syncPublicSettings]);

  const openAuthModal = useCallback(
    (mode = 'login') => {
      const params = new URLSearchParams(window.location.search);
      const next = params.get('next');
      const target = mode === 'register' ? '/register' : '/login';
      navigate(next ? `${target}?next=${encodeURIComponent(next)}` : target);
    },
    [navigate]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('login') === '1' && !authLoading && !user) {
      const next = params.get('next');
      navigate(next ? `/login?next=${encodeURIComponent(next)}` : '/login', { replace: true });
    }
  }, [authLoading, user, navigate]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network issues on logout
    }
    setUser(null);
    showToast('Signed out successfully.', 'pink');
  }, [showToast]);

  const openChangePasswordModal = useCallback(() => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    setChangePassOpen(true);
  }, [user, openAuthModal]);

  const closeChangePasswordModal = useCallback(() => {
    setChangePassOpen(false);
  }, []);

  const value = {
    user,
    setUser,
    authLoading,
    publicSettings,
    isMaintenanceMode: Boolean(publicSettings?.maintenance?.active),
    syncSession,
    logout,
    openAuthModal,
    changePassOpen,
    openChangePasswordModal,
    closeChangePasswordModal,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
