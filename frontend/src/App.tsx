import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppProviders, useAppAuth } from "./contexts/AppContext";
import { AppLayout } from "./components/AppLayout";
import { CommandPalette } from "./components/CommandPalette";

const LoginPage = lazy(() => import("./pages/LoginPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const SplitterPage = lazy(() => import("./pages/SplitterPage"));
const MigrationPage = lazy(() => import("./pages/MigrationPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const ComparePage = lazy(() => import("./pages/ComparePage"));

function PageFallback() {
  return (
    <div className="page-loading-skeleton" role="status" aria-label="Loading page">
      <div className="skeleton-line title" />
      <div className="skeleton-line subtitle" />
      <div className="skeleton-grid">
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </div>
    </div>
  );
}

function AuthenticatedRoutes() {
  const { user, loading } = useAppAuth();

  if (loading) {
    return <div className="app-loading">Loading workspace...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/splitter" element={<SplitterPage />} />
          <Route path="/migration" element={<MigrationPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/compare" element={<ComparePage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProviders>
        <CommandPalette />
        <Suspense fallback={<div className="app-loading">Loading...</div>}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/*" element={<AuthenticatedRoutes />} />
          </Routes>
        </Suspense>
      </AppProviders>
    </BrowserRouter>
  );
}