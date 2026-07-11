import React, { useState } from 'react';
import { LoginScreen } from './LoginScreen';
import { RegisterScreen } from './RegisterScreen';

export function AuthScreen(): React.ReactElement {
  const [mode, setMode] = useState<'login' | 'register'>('login');

  if (mode === 'login') {
    return <LoginScreen onNavigateToRegister={() => setMode('register')} />;
  }
  return <RegisterScreen onNavigateToLogin={() => setMode('login')} />;
}
