// v19.0.3 (Patryk): the booking form's "+ N earlier" opens the guest's card in
// Settings → Customers, over the form, and the card arrives opened. No DOM tests
// here (tests/CLAUDE.md), so this holds the wiring the live check walked.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel) => stripComments(readFileSync(join(SRC, rel), "utf8")).join("\n");
const Form = read("components/BookingFormModal.jsx");
const Panel = read("hooks/useSettingsPanel.js");
const Settings = read("components/Settings.jsx");
const Customers = read("components/CustomersSettings.jsx");
const Atoms = read("components/atoms.jsx");

describe("+ N earlier opens the guest's card", () => {
  it("is a button that hands the card's query and key to onOpenCustomer", () => {
    expect(Form).toContain("onClick={function(){onOpenCustomer(custCard.query,custCard.key);}}");
    expect(Form).toContain('title="Open this guest\'s card in Settings → Customers"');
    // The words stay the same; only a found customer gets the button.
    expect(Form).toContain('custCard&&onOpenCustomer?<button');
  });
  it("finds the card by the index's own key, and lists it by its digits or name", () => {
    expect(Form).toContain("let key=identityKey({phone:form.phone,guestId:form.guestId});");
    expect(Form).toContain("custIdx[k].guestIds.indexOf(form.guestId)>=0");
    expect(Form).toContain('const query=c.phone?c.phone.replace(/[^\\d]/g,""):String(c.name||"").trim();');
  });
  it("App opens Settings over the form, on the Customers tab", () => {
    const App = appCode().replace(/\s+/g, "");
    expect(App).toContain("onOpenCustomer={function(query,key){openCustomerCard(query,key);}}");
    expect(Panel).toMatch(/function openCustomerCard\(query,key\)\{[\s\S]*?setSettingsTab\("customers"\);\s*setCustomerSeek\(q\);\s*setCustomerSeekKey\(key\|\|null\);\s*setShowSettings\(true\);/);
  });
  it("the seek's key is forgotten when Settings closes, as its query is", () => {
    expect(Panel).toContain('setCustomerSeek("");setCustomerSeekKey(null);');
    expect(Panel).toMatch(/function openCustomerByName\(name\)\{[\s\S]*?setCustomerSeekKey\(null\);/);
  });
  it("the card arrives opened: the key seeds openKey, and a new jump remounts the tab", () => {
    expect(Settings).toContain('key={(customerSeek || "") + "|" + (customerSeekKey || "")}');
    expect(Settings).toContain("seekKey={customerSeekKey || null}");
    expect(Customers).toContain("const [openKey, setOpenKey] = useState(seekKey || null);");
  });
  it("the form under Settings stops blurring, so a third surface stays inside the four (/code-review)", () => {
    const App = appCode().replace(/\s+/g, "");
    expect(App).toContain("covered={showSettings}");
    expect(Form).toMatch(/footer=\{opened\?footerEl:NO_FOOTER_YET\}[^>]* covered=\{covered\} header=\{/);
    expect(Atoms).toContain('const blurIf = function (px) { return covered ? "none" : "blur(" + px + "px)"; };');
    // Every blur Overlay declares goes through it.
    const ov = Atoms.slice(Atoms.indexOf("export function Overlay("), Atoms.indexOf("\nexport function", Atoms.indexOf("export function Overlay(") + 10));
    expect((ov.match(/backdropFilter: blurIf\(/g) || []).length).toBe(5);
    expect(ov).not.toMatch(/backdropFilter: "blur/);
  });
});
