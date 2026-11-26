import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../contexts/ToastContext";
import { useWorkspace } from "../contexts/AppContext";

interface Command {
  title: string;
  action: () => void;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const toast = useToast();
  const { activeJob, refreshJobs } = useWorkspace();

  const allCommands: Command[] = [
    {
      title: "Go to Home",
      action: () => navigate("/"),
    },
    {
      title: "Open Schema Splitter",
      action: () => navigate("/splitter"),
    },
    {
      title: "Refresh Jobs",
      action: () => void refreshJobs(),
    },
    {
      title: "Open Schema Diff",
      action: () => navigate("/compare"),
    },
    {
      title: "Review Schema Health",
      action: () => {
        if (!activeJob || activeJob.status !== "completed") {
          toast.info("Open a completed job first to review its schema health.");
          return;
        }
        navigate("/splitter?view=health");
      },
    },
    {
      title: "Plan a Database Migration",
      action: () => navigate("/migration"),
    },
  ];
  const filtered = useMemo(() => {
    const lower = query.toLowerCase();
    return allCommands.filter((command) => command.title.toLowerCase().includes(lower));
  }, [query, activeJob, refreshJobs, navigate, toast]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="command-palette-backdrop" onClick={() => setOpen(false)}>
      <div className="command-palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          placeholder="Type a command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="command-input"
        />
        <ul className="command-list">
          {filtered.map((c, i) => (
            <li key={i} onClick={() => { c.action(); setOpen(false); }} className="command-item">
              {c.title}
            </li>
          ))}
          {filtered.length === 0 && <li className="command-item muted">No matches</li>}
        </ul>
      </div>
    </div>
  );
}
