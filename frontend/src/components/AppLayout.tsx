import { Database, LogOut } from "lucide-react";
import { NavLink, Outlet, Navigate } from "react-router-dom";
import { useAppAuth, useTheme, useWorkspace } from "../contexts/AppContext";
import type { ThemeMode } from "../contexts/AppContext";
import { initialsFor } from "../helpers";

export function AppLayout() {
  const { user, signOut } = useAppAuth();
  const { workspaceError, activeJob, openJob, refreshJobs } = useWorkspace();
  const { theme, setTheme } = useTheme();

  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="product-shell">
      <header className="product-toolbar">
        <NavLink className="product-brand" to="/">
          <span className="brand-mark"><Database size={22}/></span>
          <span>
            <strong>PGSplit</strong>
            <small>PostgreSQL tools</small>
          </span>
        </NavLink>
        <nav className="product-nav">
          <NavLink to="/" end className={({ isActive }) => isActive ? "active" : ""}>Home</NavLink>
          <NavLink to="/splitter" className={({ isActive }) => isActive ? "active" : ""}>Splitter</NavLink>
          <NavLink to="/migration" className={({ isActive }) => isActive ? "active" : ""}>Migration</NavLink>
          <NavLink to="/compare" className={({ isActive }) => isActive ? "active" : ""}>Compare</NavLink>
          <NavLink to="/profile" className={({ isActive }) => isActive ? "active" : ""}>Profile</NavLink>
        </nav>
        <div className="product-actions">
          <select aria-label="Theme" value={theme} onChange={(event) => setTheme(event.target.value as ThemeMode)}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <div className="user-chip"><span>{initialsFor(user.name || user.email)}</span><strong>{user.name || user.email}</strong></div>
          <button className="tool-button" onClick={() => void signOut()} aria-label="Log out" title="Log out"><LogOut size={18}/></button>
        </div>
      </header>
      <main className="product-main">
        {workspaceError && <div className="notice" role="alert">{workspaceError}
          <button className="tool-button" onClick={() => activeJob && !workspaceError.includes("refresh") ? void openJob(activeJob.job_id) : void refreshJobs(true)}>Reload</button>
        </div>}
        <Outlet />
      </main>
    </div>
  );
}
