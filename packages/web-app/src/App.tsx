/**
 * Root component for the Scotland Vehicle Marketplace web app.
 * Renders the OfflineIndicator and page routes.
 * Validates: Requirements 14.3, 14.6
 */

import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { OfflineIndicator } from './components/OfflineIndicator';
import { Home } from './pages/Home';

export function App(): React.ReactElement {
  return (
    <BrowserRouter>
      <OfflineIndicator />
      <Routes>
        <Route path="/" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
