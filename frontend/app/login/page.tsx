"use client";

import { Eye, EyeOff, PenLine, ScanSearch, Wrench } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { APP_NAME } from "../config";
import { api } from "../lib/api";
import { useFeedback } from "../components/feedback";
import { SiteFooter } from "../components/site-footer";
import { ThemeToggle } from "../components/theme";
import { Button } from "../components/ui/button";
import { Field, TextField } from "../components/ui/fields";

const highlights = [
  { icon: ScanSearch, text: "Crawl the public site and see what needs attention." },
  { icon: Wrench, text: "Apply a fix through a pull request on the connected repo." },
  { icon: PenLine, text: "Draft a blog post or a new page from the client profile." },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const feedback = useFeedback();

  return (
    <div className="gate">
      <aside className="gate-brand">
        <div>
          <p className="gate-kicker">{APP_NAME}</p>
          <p className="gate-lead">A private workspace for one client site.</p>
        </div>
        <ul className="gate-points">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.text}>
                <Icon aria-hidden="true" size={18} />
                <span>{item.text}</span>
              </li>
            );
          })}
        </ul>
      </aside>
      <main className="gate-main">
        <div className="gate-theme"><ThemeToggle /></div>
        <form
          className="sheet gate-card"
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            setPasswordError("");
            if (password.length < 12) {
              setPending(false);
              setPasswordError("Choose a password with at least 12 characters.");
              feedback.warning({ title: "Please fix 1 thing", message: "Choose a password with at least 12 characters.", next: "Update the password field, then sign in." });
              return;
            }
            void api("/api/auth/login", "POST", { email, password }, { success: { title: "Signed in", message: "You are signed in.", next: "The workspace is ready." } }).then((result) => {
              setPending(false);
              if (result.ok) {
                router.push("/");
                router.refresh();
              }
            });
          }}
        >
          <div className="stack">
            <p className="caption">{APP_NAME}</p>
            <h1>Sign in</h1>
            <p className="quiet">This workspace is private. Use the admin account created on the server.</p>
          </div>
          <TextField label="Email" type="email" inputMode="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <Field label="Password" error={passwordError}>
            {(field) => (
              <div className="gate-secret">
                <input
                  id={field.id}
                  type={visible ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  aria-describedby={field.describedBy}
                  aria-invalid={field.invalid || undefined}
                  onChange={(event) => setPassword(event.target.value)}
                  onFocus={(event) => { if (window.matchMedia("(max-width: 899px)").matches) event.currentTarget.scrollIntoView({ block: "nearest" }); }}
                  required
                />
                <button type="button" className="btn btn-quiet btn-sm gate-eye" aria-pressed={visible} aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>
                  {visible ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
                </button>
              </div>
            )}
          </Field>
          <Button type="submit" loading={pending}>{pending ? "Signing in" : "Sign in"}</Button>
        </form>
        <SiteFooter />
      </main>
    </div>
  );
}
