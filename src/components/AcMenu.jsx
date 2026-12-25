// src/components/AcMenu.jsx
//
// v18.14.2 — the sheet a suggestion list sits in: `AC_MENU` with `useMenuRoom`,
// so a list that opens above a form's footer stops there. The name and phone
// lists are built as elements in BookingFormModal's render, which cannot take a
// hook per list, and an unbounded one ran its last rows under the Save bar with
// the keyboard up, out of reach of its own scroll.
//
// Mounted only while its list is showing, so it is always "open". `menuRef` is
// for a caller that needs the node as well (VoucherPicker scrolls it into view).
// CountryPicker stays its own: it fades, and its height holds a search box.
//
// v19.3.0: **it never takes the focus from its field**, whose blur is what closes it.
// A browser stops Tab on a box that scrolls and holds nothing to focus (measured in Chrome
// 148), and focuses one whose scrollbar is pressed. Either way the list was gone
// under the person and the focus nowhere (measured: Tab from Gift voucher, and from Full
// name with eight guests found, landed on <body>).

import { useRef } from "react";
import { AC_MENU } from "../hooks/useAcRow";
import { useMenuRoom } from "../hooks/useMenuRoom";

// The scrollbar still drags: only the focus stays where it was.
function keepField(e) { e.preventDefault(); }

export function AcMenu({ menuRef, children }) {
  const own = useRef(null);
  const ref = menuRef || own;
  useMenuRoom(ref, true, AC_MENU.maxHeight);
  return <div ref={ref} tabIndex={-1} onMouseDown={keepField} style={AC_MENU}>{children}</div>;
}
