// tests/full-card.test.js — v19.1.0: the card that fills the screen. The hook is run by
// hand against a fake document: what matters is who takes the card down, and when.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { SHORTCUT_LAYERS } from "../src/lib/shortcuts.js";
import { timelineCode } from "./timeline-source.js";

const code = (p) => stripComments(readFileSync(new URL("../src/" + p, import.meta.url), "utf8")).join("\n");
const flat = (t) => t.replace(/\s+/g, " ");

// A small React: state cells by call order, effects run after each render.
const h = vi.hoisted(() => ({ cells: [], i: 0, fx: [], dirty: false }));
vi.mock("react", async (orig) => {
  const cell = (init) => { const k = h.i++; if (!(k in h.cells)) h.cells[k] = init(); return k; };
  const eff = (fn, deps) => {
    const k = cell(() => ({ deps: null }));
    const old = h.cells[k].deps;
    if (!old || !deps || deps.some((d, n) => !Object.is(d, old[n]))) { h.cells[k].deps = deps || []; h.fx.push(fn); }
  };
  return Object.assign({}, await orig(), {
    useState: (v) => { const k = cell(() => (typeof v === "function" ? v() : v)); return [h.cells[k], (n) => { h.cells[k] = typeof n === "function" ? n(h.cells[k]) : n; }]; },
    useRef: (v) => h.cells[cell(() => ({ current: v }))],
    useEffect: eff, useLayoutEffect: eff,
  });
});
const { useFullCard: runHook } = await import("../src/hooks/useFullCard.js");

let doc, on;
const render = (busy = false, lost = {}) => { h.i = 0; h.fx = []; const r = runHook({ busy, ...lost }); h.fx.forEach((f) => f()); return r; };
beforeEach(() => {
  h.cells = []; on = {};
  doc = {
    fullscreenElement: null, querySelector: () => null,
    addEventListener: (n, f) => { on[n] = f; }, removeEventListener: () => {},
    exitFullscreen: vi.fn(() => { doc.fullscreenElement = null; return Promise.resolve(); }),
    documentElement: { dataset: {}, requestFullscreen: vi.fn(() => { doc.fullscreenElement = doc.documentElement; return Promise.resolve(); }) },
  };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());
const settle = async () => { for (let n = 0; n < 4; n++) await Promise.resolve(); };
const leftByBrowser = async () => { await settle(); doc.fullscreenElement = null; on.fullscreenchange(); };

describe("the full-screen card", () => {
  it("asks the browser to hide its bars, and gives them back", async () => {
    render().setFullCard(true);
    expect(render().full).toBe(true);
    await settle();
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledWith({ navigationUI: "hide" });
    render().setFullCard(false);
    expect(render().full).toBe(false);
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1);
  });
  it("fills the app's window where the browser has no full screen (an iPhone)", () => {
    delete doc.documentElement.requestFullscreen;
    render().setFullCard(true);
    expect(render().full).toBe(true);
    render().setFullCard(false);
    expect(render().full).toBe(false);
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });
  it("does not ask an iPad, whose Safari draws its own way out over the bar's buttons", () => {
    vi.stubGlobal("navigator", { standalone: false });
    render().setFullCard(true);
    expect(render().full).toBe(true);
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled();
  });
  it("stays when the browser refuses", async () => {
    doc.documentElement.requestFullscreen = vi.fn(() => Promise.reject(new Error("no")));
    render().setFullCard(true);
    await Promise.resolve(); await Promise.resolve();
    expect(render().full).toBe(true);
  });
  // The tablet's browser takes half a second to get there (v19.1.0 /code-review).
  const late = (to) => {
    let land;
    const ask = vi.fn(() => new Promise((ok) => { land = () => { doc.fullscreenElement = to(); on.fullscreenchange(); ok(); }; }));
    return { ask, land: async () => { land(); await settle(); } };
  };
  it("takes the browser back out when it arrives after the card has gone", async () => {
    const go = late(() => doc.documentElement);
    doc.documentElement.requestFullscreen = go.ask;
    render().setFullCard(true);
    render().setFullCard(false);
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
    await go.land();
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(doc.fullscreenElement).toBe(null);
    expect(render().full).toBe(false);
  });
  it("leaves the browser there when the card came back before it arrived", async () => {
    const go = late(() => doc.documentElement);
    doc.documentElement.requestFullscreen = go.ask;
    render().setFullCard(true); render().setFullCard(false); render().setFullCard(true);
    await go.land();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
    expect(render().full).toBe(true);
  });
  it("puts the browser back in when the card is opened while it is still leaving", async () => {
    const out = late(() => null);
    render().setFullCard(true);
    await settle();
    doc.exitFullscreen = out.ask;
    render().setFullCard(false); render().setFullCard(true);
    await out.land();
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledTimes(2);
    expect(doc.fullscreenElement).toBe(doc.documentElement);
    expect(render().full).toBe(true);
  });
  // Measured on the tablet: the browser says it has left up to a frame after it did, and by
  // then the way back in had been asked for. Read as a person's Back, it took the card down.
  it("does not take the news of its own way out for somebody's Back", async () => {
    render().setFullCard(true); render();
    await settle();
    const back = late(() => doc.documentElement);
    render().setFullCard(false);               // the browser has left; its event has not come
    doc.documentElement.requestFullscreen = back.ask;
    render().setFullCard(true);
    await settle();
    on.fullscreenchange();
    expect(render().full).toBe(true);
    await back.land();
    expect(doc.fullscreenElement).toBe(doc.documentElement);
    expect(render().full).toBe(true);
  });
  it("goes when the browser's own Escape or Back leaves, with nothing open", async () => {
    render().setFullCard(true); render();
    await leftByBrowser();
    expect(render().full).toBe(false);
  });
  it("stays when they were pressed with a window open over it", async () => {
    render().setFullCard(true); render(true);
    await leftByBrowser();
    expect(render(true).full).toBe(true);
  });
  it("stays when they were pressed to close a menu", async () => {
    doc.querySelector = (q) => (q.includes('[role="menu"]') ? {} : null);
    render().setFullCard(true); render();
    await leftByBrowser();
    expect(render().full).toBe(true);
  });
  // The status card and the Plan's table card are neither a window of the stack nor a menu.
  it("stays when they were pressed with a status card open, and one that is leaving does not count", async () => {
    doc.querySelector = (q) => (q.includes("[data-popup]") ? {} : null);
    render().setFullCard(true); render();
    await leftByBrowser();
    expect(render().full).toBe(true);
    const shell = code("components/atoms.jsx").split("export function PopupShell(")[1];
    expect(shell.slice(0, 900)).toContain('data-popup={leaving ? undefined : ""}');
  });
  it("leaves alone a browser that was full screen before", () => {
    doc.fullscreenElement = doc.documentElement;
    render().setFullCard(true); render();
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled();
    render().setFullCard(false);
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });
  it("folds the notices away on the way in", () => {
    const a = render(); a.setNotesOpen(true); a.setFullCard(true);
    expect(render().notesOpen).toBe(false);
  });
  // `twice`: a state adjusted during render shows in the next one.
  const twice = (lost) => { render(false, lost); return render(false, lost); };
  it("opens the notices by itself for a save that did not land, and folds them once it is settled", () => {
    render().setFullCard(true);
    expect(render().notesOpen).toBe(false);
    for (const lost of [{ parked: 1 }, { warning: "Couldn't save" }]) {
      expect(twice(lost).notesOpen, JSON.stringify(lost)).toBe(true);
      expect(twice({}).notesOpen, "settled").toBe(false);
    }
  });
  it("leaves the bell to whoever used it", () => {
    render().setFullCard(true);
    twice({ parked: 1 }).setNotesOpen(false);
    expect(twice({ parked: 1 }).notesOpen, "folded by hand, and nothing new").toBe(false);
    expect(twice({ parked: 2 }).notesOpen, "another one").toBe(true);
    twice({ parked: 2 }).setNotesOpen(false);
    expect(twice({ parked: 1 }).notesOpen, "one of the two settled").toBe(false);
    twice({}).setNotesOpen(true);
    twice({ parked: 1 });
    expect(twice({}).notesOpen, "opened by hand, so it stays").toBe(true);
  });
  it("a second warning is news even over a first", () => {
    render().setFullCard(true);
    twice({ warning: "A" }).setNotesOpen(false);
    expect(twice({ warning: "A" }).notesOpen).toBe(false);
    expect(twice({ warning: "B" }).notesOpen).toBe(true);
  });
  it("goes in with the notices open while something is still unsaved", () => {
    twice({ parked: 1 }).setFullCard(true);
    expect(render(false, { parked: 1 }).notesOpen).toBe(true);
    render(false, { parked: 1 }).setFullCard(false);
    expect(render(false, { parked: 1 }).notesOpen).toBe(false);
  });
  it("is told what did not save", () => {
    expect(appCode()).toContain("useFullCard({busy:modalStack.length>0,warning:writeWarning,parked:parkedWrites.length+outbox.olderLabels.length})");
  });
});

describe("its notices", () => {
  it("open whole on the bell's tap, and shut the bell again when the last one goes", () => {
    const app = flat(appCode());
    expect(app).toContain("collapseMax={full?Infinity:generalSettings.lateCollapseMax}");
    expect(app).toContain("if(notesOpen&&!notifSections.length) setNotesOpen(false);");
  });
});

describe("its key", () => {
  const answers = (shift) => {
    const layers = SHORTCUT_LAYERS.filter((l) => l.name === "global" || l.name === "timeline");
    for (const l of layers) for (const r of l.rows) if (r.keys.includes("f") && (!r.shift || shift)) return r.id;
    return null;
  };
  it("is asked before the Timeline's F, which does not look at Shift", () => {
    const names = SHORTCUT_LAYERS.map((l) => l.name);
    expect(names.indexOf("global")).toBeLessThan(names.indexOf("timeline"));
    const row = SHORTCUT_LAYERS.find((l) => l.name === "global").rows.find((r) => r.id === "fullCard");
    expect(row).toMatchObject({ keys: ["f"], shift: true });
  });
  it("answers Shift+F, and leaves a plain F to Follow", () => {
    expect(answers(true)).toBe("fullCard");
    expect(answers(false)).toBe("follow");
  });
});

describe("how it is wired", () => {
  const app = flat(appCode());
  it("keeps a split as it is, both views (Patryk)", () => {
    expect(app).toContain("const activeView=split?split[focusedPane]:view;");
    expect(app).not.toMatch(/split=full|storedSplit/);
  });
  it("gives a split one button, after its tools in the header, and its panes none", () => {
    expect(app).toContain("const onFull=full||headFull||titleFull||split?null:VA.onFull;");
    const tools = code("components/ViewSwitcher.jsx");
    expect(tools.indexOf("<FullCardButton split onPress={onFull} />")).toBeGreaterThan(tools.indexOf("onClick={onExitSplit}"));
  });
  it("has the split's tools in the view menu, a refused turn still answering", () => {
    const menu = code("components/ViewMenu.jsx");
    expect(menu).toContain("split ? split.a === v || split.b === v : v === view");
    for (const f of ["onSwapSides", "onToggleDir", "onExitSplit"]) expect(menu).toContain("onPick: " + f);
    expect(menu).toContain("refused: !canTurn");
    const pick = code("components/ActionMenu.jsx");
    expect(pick).toContain("if (it.inactive) return;");
    expect(pick).toContain("it.inactive || it.refused");
  });
  it("keeps the phone's bottom bar, which lives in the hidden header", () => {
    expect(app).toContain('const HEADER_AWAY={position:"absolute",visibility:"hidden",height:0,overflow:"hidden"};');
    expect(app).toMatch(/const MOBILE_BAR=\{ position:"fixed",[^}]*visibility:"visible"/);
  });
  it("keeps the rows set in full screen apart from the normal view's", () => {
    expect(app).toContain("fitRows={rows.fit} canFit={canFit}");
    expect(app).toContain("rowSize={rows.hand}");
    const hook = code("hooks/useShellPrefs.js");
    expect(hook).toContain('const where=full?"full":"normal";');
    expect(hook).toContain("fit:canFit&&rowSize.full===null}");
  });
  it("keeps the Plan's width in full screen apart, and in the normal view it is Settings' switch (Patryk)", () => {
    expect(app).toContain("fitRoom={planFits} canFit={canFit} onWide={VA.onPlanWide}");
    const hook = code("hooks/useShellPrefs.js");
    expect(hook).toContain("const planFits=canFit&&(full?!planWideFull:fitHeight.plan);");
    expect(hook).toContain('if(!full){ onSetFitHeight("plan",!wide); return; }');
    expect(code("components/PlanView.jsx")).toContain("{canFit ? <PlanWidthButton on={!fitRoom} onPress={onWide} /> : null}");
  });
  it("swaps the view without leaving, from one button after what is waiting (Patryk)", () => {
    expect(app).toContain("view={activeView} onView={pickView} split={split}");
    const bar = code("components/FullBar.jsx");
    const at = (t) => { const i = bar.indexOf(t, bar.indexOf('marginLeft: "auto", display')); expect(i, t).toBeGreaterThan(0); return i; };
    expect(at("<ChatIcon")).toBeLessThan(at("{viewMenu}"));
    expect(at("{viewMenu}")).toBeLessThan(at("onClick={onWalkin}"));
    const menu = code("components/ViewMenu.jsx");
    expect(menu).toContain('"View, " + (split ? VIEW_LABEL[split.a] + " and " + VIEW_LABEL[split.b] : VIEW_LABEL[view])');
    expect(menu).toContain(": v === view, many: !!split");
  });
  it("offers Today on any other day, leaving out of the row so Follow's return wraps nothing (Patryk)", () => {
    expect(app).toContain("isToday={isViewToday} onToday={function(){goToDate(todayStr());}}");
    const bar = code("components/FullBar.jsx");
    expect(bar).toContain("<Presence show={!isToday}");
    expect(bar).toContain('style={isToday && !isMobile ? { position: "absolute"');
    expect(bar.indexOf("{isMobile ? todayBtn :")).toBeGreaterThan(bar.indexOf("</nav>"));
    expect(bar.indexOf("{isMobile ? todayBtn :")).toBeLessThan(bar.indexOf("<div ref={slotRef}"));
  });
  it("gives a phone's first line to the day and the way out alone, so the corner is always the exit", () => {
    const bar = code("components/FullBar.jsx");
    const line = bar.split('{ flexBasis: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" } : { display: "contents" }')[1];
    const first = line.slice(0, line.indexOf("{isMobile ? todayBtn :"));
    expect(first).toContain('<nav aria-label="Date"');
    expect(first).toMatch(/\{viewMenu\}<FullCardButton exit onPress=\{onExit\} \/><\/div> : null\}\s*<\/div>\s*$/);
    expect(first).not.toMatch(/BellIcon|ChatIcon/);
    expect(bar, "nothing is put before it by hand").not.toMatch(/\border:/);
    expect(readFileSync(new URL("../src/index.css", import.meta.url), "utf8")).toContain(".mgt-gone-empty:empty { display: none !important; }");
  });
  it("counts the notices in the bar, never in App's render", () => {
    expect(app).not.toMatch(/notifSections\.reduce/);
    expect(code("components/FullBar.jsx")).toContain("sections.reduce(");
  });
  it("gives every card its button, last on its own controls", () => {
    for (const f of ["TimelineView", "ListView", "PlanView"]) {
      expect(code("components/" + f + ".jsx")).toContain('<FullCardButton onPress={onFull} />');
    }
  });
  it("puts a phone's button in the title row, where it can never take a line of its own (Patryk)", () => {
    expect(app).toContain("const titleFull=isMobile&&!full;");
    expect(app).toMatch(/\{titleFull\?<FullCardButton [^>]*\/>:null\}\{connStatus\}/);
  });
  it("is one motion: everything is drawn at its new size and the page fades (the review, A5)", () => {
    const hook = code("hooks/useFullCard.js");
    expect(hook, "both ways, before the paint").toMatch(/was\.current = full;\s*const el = shellRef\.current;\s*if \(!el\) return;\s*holdStill\(\);/);
    expect(hook, "a tablet's own bars change the size a moment later").toMatch(/function changed\(\) \{\s*holdStill\(\);/);
    expect(app, "a className of React's would wipe the class").toMatch(/<div\s*ref=\{shellRef\}\s*style=/);
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    expect(css).toContain(".mgt-still, .mgt-still * { transition: none !important; }");
  });

  // Two −/+ groups side by side: each says which way it stretches. A phone's bar has no
  // room for the zoom's (at 390px it cost a line), and the tablet's header has one group.
  it("marks the zoom where the row height stands beside it, not on a phone", () => {
    expect(flat(appCode())).toContain("zoomMark={full&&!isMobile}");
    expect(flat(appCode())).toContain("<TimelineZoomControls terse zoom=");
    expect(flat(timelineCode())).toContain("<TimelineZoomControls terse={full} mark={zoomMark}");
    expect(code("components/TimelineZoomControls.jsx")).toContain("{mark ? <span style={{ marginRight: SP.tight }}><WidthIcon size={IC.inline} /></span> : null}");
    expect(code("components/TimelineRowControls.jsx")).toContain("<RowHeightIcon size={IC.inline} />");
  });

  // v19.2.0 (Patryk): it dropped the legend and the hint "whatever the height", so a
  // desktop with rows at their 72px limit and room to spare had none either. Full screen
  // takes the normal view's rule now, so neither fit may be told which card it is in.
  it("keeps the legends on the normal view's own rule", () => {
    for (const f of ["useRowFit", "usePlanFit"]) {
      const src = code("hooks/" + f + ".js");
      expect(src).toContain("keyH: keyH");
      expect(src).toContain("showKey: fit ? fit.showKey : true");
      expect(src, f).not.toMatch(/noKey|full/);
    }
    for (const src of [timelineCode(), code("components/PlanView.jsx")]) expect(flat(src)).not.toMatch(/use(Row|Plan)Fit\(\{[^}]*full/);
  });
});
