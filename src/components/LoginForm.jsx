// src/components/LoginForm.jsx
//
// The email and password sign-in: two fields, the error line and Log in. The
// fields and the Firebase error wording are the login screen's since v15
// (Phase B5); v19.0.0 phase 4 moved them here, because the lock screen offers
// the same sign-in ("Sign in with email") inside its own card.
//
// A `<form>`, and Enter submits by the browser's implicit submission instead of
// a key handler: on the lock screen every keydown is stopped before React sees
// it (lib/lock-keys.js), and a default action is the one thing stopping an
// event does not cancel. On the login screen it is the same behaviour as the
// key handler it replaced: Enter in either field logs in. `noValidate`, so an
// email typed without an "@" still reaches Firebase's own wording rather than
// a browser bubble, as before.

import { useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "../firebase";
import { T } from "../lib/constants";
import { mkInp, mkBtn, BusyMark, InlineAlert, Reveal } from "./atoms";

// Signing in here and now, on the main app: the login screen's.
function signInHere(email, password) {
  return signInWithEmailAndPassword(auth, email, password).then(function (cred) { return cred.user; });
}

// The email and password fields and the Log in button. `onSignedIn(user)` is
// told about a sign-in that worked (the lock screen unlocks for that person);
// `signIn(email, password)` is how, resolving to the user, or to null when the
// sign-in was called off while it was on its way (the lock screen's Back), which
// is neither a success nor an error. `autoFocus` puts the cursor in the email field, for a form the person has
// just asked for. `initialEmail` (v19.0.0 phase 6) fills the email in, for a
// person the lock screen already knows (Forgot PIN), and the cursor then
// starts in the password.
export function LoginForm({ onSignedIn, signIn, autoFocus, initialEmail }) {
  const [email, setEmail] = useState(initialEmail || "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function handleLogin(e) {
    if (e) e.preventDefault();
    if (loading) return;
    if (!email || !password) {
      setError("Please enter email and password.");
      return;
    }
    setLoading(true);
    setError("");
    (signIn || signInHere)(email, password)
      .then((user) => {
        setLoading(false);
        if (onSignedIn && user) onSignedIn(user);
      })
      .catch((err) => {
        setLoading(false);
        // Firebase emits a handful of credential-related error codes that all
        // mean the same thing to a human ("login didn't work"). Lump them.
        if (err.code === "auth/invalid-credential"
          || err.code === "auth/wrong-password"
          || err.code === "auth/user-not-found") {
          setError("Invalid email or password.");
        } else if (err.code === "auth/too-many-requests") {
          setError("Too many attempts. Please wait a moment.");
        } else {
          setError("Login failed. Please try again.");
        }
      });
  }

  return (
    <form onSubmit={handleLogin} noValidate style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input
        type="email"
        aria-label="Email"
        title="The email address of your staff account"
        autoComplete="username"
        autoFocus={!!autoFocus && !initialEmail}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        className="mgt-hover-scale"
        style={mkInp()}
      />
      <input
        type="password"
        aria-label="Password"
        title="The password of your staff account"
        autoComplete="current-password"
        // v18.3.0 (N9): the keyboard's own key reads "go". On an iPhone the
        // accessory bar covers the card's Log in button while this field
        // has focus, and Enter submits the form.
        enterKeyHint="go"
        autoFocus={!!autoFocus && !!initialEmail}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password"
        className="mgt-hover-scale"
        style={mkInp()}
      />
      {/* v17.15.2 (follow-up): the tenth banned triple, and the one a new
          member of staff meets FIRST. It is a form refusing to submit, which
          is exactly what InlineAlert is — the `role="alert"` wrapper stays
          mounted with only the child conditional, per the live-region rule,
          and the Reveal gives it the enter/exit it never had. */}
      <div role="alert"><Reveal show={!!error}>{error ? (
        <InlineAlert>{error}</InlineAlert>
      ) : null}</Reveal></div>
      <button
        type="submit"
        title="Log in with this email and password"
        disabled={loading}
        className="mgt-hover-scale"
        style={{
          ...mkBtn({ background: "var(--accent)", fontSize: T.lead, minHeight: 44, padding: "12px" }),
          opacity: loading ? 0.7 : 1,
          cursor: loading ? "wait" : "pointer"
        }}
      >
        {loading ? <><BusyMark />Logging in…</> : "Log in"}
      </button>
    </form>
  );
}
