// src/components/whatsapp/ConversationMenu.jsx
// The inbox's ⋯ (a conversation's header) and its WhatsApp mark's menu. Since
// v19.0.3 the menu itself is `ActionMenu` (components/ActionMenu.jsx), which the
// booking form uses too, and whose header keeps this file's history. This wrapper
// gives it the inbox's one difference: the Re-check arrow the ⋯ turns into while
// a re-check runs (`busy`), which lives in WaIcons and so cannot be imported by a
// file outside whatsapp/ without pulling the inbox into the startup bundle.
import { ActionMenu } from "../ActionMenu";
import { RecheckIcon } from "./WaIcons";

export function ConversationMenu(props) {
  return <ActionMenu busyIcon={RecheckIcon} {...props} />;
}
