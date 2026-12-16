import { SchemaArt } from "./Sample";
import { Database } from "lucide-react";
import { FormEvent, useState, useEffect } from "react";
import { passwordStrength } from "../hooks/useAuth";

export function AuthScreen({ onSignIn, onSignUp }: { onSignIn: (email: string, password: string, remember: boolean) => Promise<unknown>; onSignUp: (name: string, email: string, password: string, confirm: string) => Promise<unknown> }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [signupPassword, setSignupPassword] = useState("");
  const [registration, setRegistration] = useState(false);
  useEffect(() => {
    fetch("/api/capabilities").then(r=>r.json()).then(c=>setRegistration(c.registration === true))
      .catch(()=>setMessage("Cannot load server settings. Refresh to retry."));
  }, []);
  const score = passwordStrength(signupPassword);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await onSignIn(String(form.get("email") || ""), String(form.get("password") || ""), Boolean(form.get("remember")));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await onSignUp(String(form.get("name") || ""), String(form.get("email") || ""), String(form.get("password") || ""), String(form.get("confirm") || ""));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <section className="auth-screen">
      <div className="auth-visual"><div className="auth-logo"><Database/> PGSplit</div>
        <h1>See how your tables connect.</h1><p>Explore a PostgreSQL dump, inspect its SQL and plan a restore from one workspace.</p><SchemaArt/>
      </div>
      <div className="auth-card">
        <div className="auth-card-header"><span className="eyebrow">Private workspace</span><h2>{mode === "signup" ? "Create an account" : "Sign in to continue"}</h2><p>Use your workspace email and password to access your dump analysis jobs.</p></div>
        {registration ? <div className="segmented auth-tabs"><button className={`segment ${mode === "login" ? "active" : ""}`} onClick={() => { setMode("login"); setMessage(""); }}>Login</button><button className={`segment ${mode === "signup" ? "active" : ""}`} onClick={() => { setMode("signup"); setMessage(""); }}>Sign up</button></div> : <p>Contact the workspace administrator for access or password recovery.</p>}
        {mode === "login" ? <form className="auth-form active" onSubmit={handleLogin}><label htmlFor="auth-email">Email</label><input required id="auth-email" name="email" type="email" placeholder="you@example.com" /><label htmlFor="auth-password">Password</label><div className="password-field"><input required id="auth-password" name="password" type={showPassword ? "text" : "password"} placeholder="Your password" /><button className="password-toggle" type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide" : "Show"}</button></div><label className="check-row"><input name="remember" type="checkbox" defaultChecked /> Keep me signed in</label><button className="run-button auth-submit">Login</button></form> : <form className="auth-form active" onSubmit={handleSignup}><label htmlFor="auth-name">Name</label><input required id="auth-name" name="name" placeholder="Your name" /><label htmlFor="auth-email">Email</label><input required id="auth-email" name="email" type="email" placeholder="you@example.com" /><label htmlFor="auth-password">Password</label><input required id="auth-password" name="password" type="password" placeholder="At least 8 characters" value={signupPassword} onChange={(event) => setSignupPassword(event.target.value)} /><div className="strength-meter"><span className={score >= 4 ? "strong" : score >= 3 ? "medium" : ""} style={{ width: `${[0, 18, 42, 72, 100][score]}%` }} /></div><p className="auth-hint">{score >= 4 ? "Strong password." : "Use 8+ characters with letters, numbers, and symbols."}</p><label htmlFor="auth-confirm">Confirm password</label><input required id="auth-confirm" name="confirm" type="password" placeholder="Repeat password" /><button className="run-button auth-submit">Create Account</button></form>}
        <div role="alert" className={`auth-message ${message ? "error" : ""}`}>{message}</div>
        <div className="auth-footer"><span>PGSplit · PostgreSQL workspace</span></div>
      </div>
    </section>
  );
}
