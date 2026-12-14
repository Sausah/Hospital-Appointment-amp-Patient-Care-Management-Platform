"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { UserRole } from "@medicore/shared-types";
import { apiFetch } from "./api";

export interface SessionUser {
  userId: string;
  email: string;
  role: UserRole;
  staffProfileId?: string | null;
  patientProfileId?: string | null;
  departmentId?: string | null;
}

interface AuthContextValue {
  user: SessionUser | null;
  accessToken: string | null;
  isLoading: boolean;
  setSession: (accessToken: string, refreshToken: string, user: SessionUser) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STORAGE_KEY = "medicore_session";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          accessToken: string;
          refreshToken: string;
          user: SessionUser;
        };
        setAccessToken(parsed.accessToken);
        setRefreshToken(parsed.refreshToken);
        setUser(parsed.user);
      }
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const setSession = useCallback((nextAccess: string, nextRefresh: string, nextUser: SessionUser) => {
    setAccessToken(nextAccess);
    setRefreshToken(nextRefresh);
    setUser(nextUser);
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ accessToken: nextAccess, refreshToken: nextRefresh, user: nextUser })
      );
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (accessToken) {
        await apiFetch("/auth/logout", {
          method: "POST",
          token: accessToken,
          body: JSON.stringify({ refreshToken })
        });
      }
    } catch {
      // Clear local session regardless of server logout failure
    } finally {
      setAccessToken(null);
      setRefreshToken(null);
      setUser(null);
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
  }, [accessToken, refreshToken]);

  return (
    <AuthContext.Provider value={{ user, accessToken, isLoading, setSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
