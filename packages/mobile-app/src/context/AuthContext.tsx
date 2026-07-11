import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { setAuthToken } from '../api/client';
import { decodeJwt } from '../api/jwt';
import * as authApi from '../api/auth';

interface UserInfo {
  userId: string;
  accountType: 'general' | 'trader';
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: UserInfo | null;
  isAuthenticated: boolean;
}

interface AuthContextValue extends AuthState {
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (payload: authApi.RegisterPayload) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [state, setState] = useState<AuthState>({
    accessToken: null,
    refreshToken: null,
    user: null,
    isAuthenticated: false,
  });

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await authApi.login({ email, password });
    setAuthToken(result.accessToken);
    const payload = decodeJwt(result.accessToken);
    setState({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: payload && payload.userId
        ? { userId: payload.userId, accountType: payload.accountType }
        : null,
      isAuthenticated: true,
    });
  }, []);

  const signUp = useCallback(async (payload: authApi.RegisterPayload) => {
    await authApi.register(payload);
    await signIn(payload.email, payload.password);
  }, [signIn]);

  const signOut = useCallback(async () => {
    if (state.refreshToken) {
      try {
        await authApi.logout(state.refreshToken);
      } catch {
        // Ignore logout errors
      }
    }
    setAuthToken(null);
    setState({ accessToken: null, refreshToken: null, user: null, isAuthenticated: false });
  }, [state.refreshToken]);

  return (
    <AuthContext.Provider value={{ ...state, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
