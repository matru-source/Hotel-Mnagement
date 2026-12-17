'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AuthenticatedUserProfile, AuthTokensDto } from '@hrms/shared';
import {
  apiFetch,
  clearStoredTokens,
  getStoredTokens,
  storeTokens,
} from '@/lib/api-client';

interface LoginInput {
  identifier: string;
  password: string;
  organizationSlug?: string;
}

interface AuthContextValue {
  user: AuthenticatedUserProfile | null;
  loading: boolean;
  selectedPropertyId: string | null;
  setSelectedPropertyId: (id: string | null) => void;
  hasPermission: (permissionCode: string) => boolean;
  login: (input: LoginInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);

  const syncDefaultProperty = useCallback((profile: AuthenticatedUserProfile) => {
    const firstAssigned = profile.propertyAssignments.find((a) => a.propertyId)?.propertyId ?? null;
    setSelectedPropertyId((prev) => prev ?? firstAssigned);
  }, []);

  const refreshProfile = useCallback(async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const profile = await apiFetch<AuthenticatedUserProfile>('/auth/me');
      setUser(profile);
      syncDefaultProperty(profile);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [syncDefaultProperty]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(
    async (input: LoginInput) => {
      const data = await apiFetch<{
        tokens: AuthTokensDto;
        user: AuthenticatedUserProfile;
      }>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(input),
      });

      storeTokens(data.tokens);
      setUser(data.user);
      syncDefaultProperty(data.user);
    },
    [syncDefaultProperty],
  );

  const logout = useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    try {
      if (refreshToken) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        });
      }
    } finally {
      clearStoredTokens();
      setUser(null);
      setSelectedPropertyId(null);
    }
  }, []);

  const hasPermission = useCallback(
    (permissionCode: string) => Boolean(user?.permissions.includes(permissionCode)),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      selectedPropertyId,
      setSelectedPropertyId,
      hasPermission,
      login,
      logout,
      refreshProfile,
    }),
    [user, loading, selectedPropertyId, hasPermission, login, logout, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
