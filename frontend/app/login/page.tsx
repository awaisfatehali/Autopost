"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { APP_NAME } from "../config";
import { api } from "../lib/api";
import { useFeedback } from "../components/feedback";
import { Button } from "../components/ui/button";
import { TextField } from "../components/ui/fields";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [pending, setPending] = useState(false);
  const feedback = useFeedback();

  return (
    <div className="login-wrap">
      <form
        className="sheet login-card"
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
        <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <TextField id="password" label="Password" type="password" autoComplete="current-password" value={password} error={passwordError} onChange={(event) => setPassword(event.target.value)} required />
        <Button type="submit" loading={pending}>{pending ? "Signing in" : "Sign in"}</Button>
      </form>
    </div>
  );
}
