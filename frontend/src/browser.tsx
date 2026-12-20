import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, NavLink } from "react-router-dom";
import { Database } from "lucide-react";
import { AppProviders, useTheme, useWorkspace, type ThemeMode } from "./contexts/AppContext";
import SplitterPage from "./pages/SplitterPage";
import { installWorkspace } from "./browserWorkspace";
import "./styles.css";
import "./workspace.css";
import "./browser.css";

let message = "";
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
installWorkspace(value => { message = value; listeners.forEach(listener => listener()); });

function Workspace() {
  const { theme, setTheme } = useTheme();
  const { workspaceError } = useWorkspace();
  const status = useSyncExternalStore(subscribe, () => message);
  return <div className="product-shell">
    <header className="product-toolbar">
      <a href="../" className="product-brand"><span className="brand-mark"><Database size={22}/></span><strong>PGSplit</strong></a>
      <nav className="product-nav">
        <a href="../" target="_blank" rel="noreferrer">Guide</a>
        <NavLink to="/splitter">Splitter</NavLink>
      </nav>
      <div className="product-actions">
        <span role="status" className="engine-status">{status}</span>
        <select aria-label="Theme" value={theme} onChange={e => setTheme(e.target.value as ThemeMode)}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </div>
    </header>
    <main className="product-main">
      {workspaceError && <div role="alert" className="notice">{workspaceError}</div>}
      <SplitterPage />
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(
  <MemoryRouter initialEntries={["/splitter?new=1"]}><AppProviders><Workspace /></AppProviders></MemoryRouter>
);
