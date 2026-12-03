"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/components/ui/icon";

export function AuthModal({ onClose }: { onClose: () => void }) {
  const [signup, setSignup] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="modal-close icon-button" onClick={onClose} aria-label="Close sign in"><Icon name="close"/></button><h2 id="auth-title">{signup ? "Create account" : "Sign in"}</h2><form onSubmit={async (e) => {
    e.preventDefault(); if (!supabase) return; setBusy(true); setMessage("");
    const form = new FormData(e.currentTarget); const credentials = { email: String(form.get("email")), password: String(form.get("password")) };
    try {
      const { data, error } = signup ? await supabase.auth.signUp(credentials) : await supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (data.session) onClose(); else setMessage("Check your email to confirm your account, then sign in.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Sign in failed."); } finally { setBusy(false); }
  }}><label>Email<input name="email" type="email" required autoComplete="email" autoFocus/></label><label>Password<input name="password" type="password" minLength={8} required autoComplete={signup ? "new-password" : "current-password"}/></label>{message && <p role="status" className="form-message">{message}</p>}<button className="primary-button" disabled={busy}>{busy ? "One moment…" : signup ? "Create account" : "Sign in"}</button></form><button className="text-button" onClick={() => { setSignup(!signup); setMessage(""); }}>{signup ? "Already have an account? Sign in" : "Create an account"}</button></section></div>;
}
