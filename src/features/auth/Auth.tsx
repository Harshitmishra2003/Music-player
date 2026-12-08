import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { auth } from "@/services/firebase";

export function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, email, password);
      nav("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  };

  return (
    <div className="auth-card">
      <h2>Login</h2>
      <form onSubmit={submit}>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button type="submit">Login</button>
        <p>New here? <Link to="/signup">Create an account</Link></p>
      </form>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

export function Signup() {
  const nav = useNavigate();
  const [f, setF] = useState({ first: "", last: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.password !== f.confirm) return setError("Passwords do not match.");
    try {
      const { user } = await createUserWithEmailAndPassword(auth, f.email.trim(), f.password);
      await updateProfile(user, { displayName: `${f.first} ${f.last}`.trim() });
      nav("/onboarding/language");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  };

  return (
    <div className="auth-card">
      <h2>Create an account</h2>
      <form onSubmit={submit}>
        <input placeholder="First name" value={f.first} onChange={set("first")} required />
        <input placeholder="Surname" value={f.last} onChange={set("last")} required />
        <input type="email" placeholder="Email" value={f.email} onChange={set("email")} required />
        <input type="password" placeholder="Password" value={f.password} onChange={set("password")} required />
        <input type="password" placeholder="Confirm password" value={f.confirm} onChange={set("confirm")} required />
        <button type="submit">Sign up</button>
        <p>Already have an account? <Link to="/login">Login</Link></p>
      </form>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
