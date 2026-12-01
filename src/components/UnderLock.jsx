// src/components/UnderLock.jsx
//
// v19.0.0 (/security-review) — what stands under a PIN device's lock is closed,
// not only hidden. `LockCover` is an opaque layer over a MOUNTED app, and opaque
// answers the eye alone: with a booking form open under the lock, Find in page
// found the guest, and a screen reader could read the form, its phone number
// and its Delete button (measured on DEV).
//
// App draws the app inside this, and `inert` reaches everything in it: the page,
// every modal over it, the toasts' live regions. A key already could not
// (`lib/lock-keys.js`); this is for what is not a key. `display: contents`,
// because the element is for the attribute and the layout must not see it.
//
// What is portalled to <body> stands outside it and asks `UnderLockContext`
// (atoms): `PopupShell` is the one that does. The two print sheets are portalled
// too, and App does not mount them while locked. `tests/under-lock.test.js`
// lists every portal, so a new one has to decide.
import { UnderLockContext } from "./atoms";

const WRAP = { display: "contents" };

export function UnderLock({ locked, children }) {
  return (
    <UnderLockContext.Provider value={!!locked}>
      <div inert={!!locked} style={WRAP}>{children}</div>
    </UnderLockContext.Provider>
  );
}
