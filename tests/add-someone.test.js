// tests/add-someone.test.js — v19.0.0 /code-review: what Settings' Add someone does
// with an ANSWER that comes after Cancel. Signing them in takes as long as the
// network does, and keeping the copy of it a moment more, and Cancel ("Close without
// adding anybody") can be pressed in either.
//
// The form's own two functions, lifted from its source and run with no DOM
// (tests/lift.js), with a vault that answers when each scenario says.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { liftFunction, compiler } from "./lift.js";

const SRC = stripComments(readFileSync(new URL("../src/components/PinSettings.jsx", import.meta.url), "utf8")).join("\n");
const FORM = SRC.slice(SRC.indexOf("function AddSomeone("), SRC.indexOf("function PinBoxes("));
const LIFTED = ["submit", "cancel"].map((n) => liftFunction(FORM, n));
const compile = compiler({});
const flush = () => new Promise((r) => setTimeout(r, 0));

function form() {
  const h = { log: [] };
  h.fn = compile(SRC, LIFTED, {
    busy: false, email: "b@x.es", pw: "right", asked: { current: 0 },
    setBusy: (v) => h.log.push(v ? "busy" : "not busy"),
    setErr: (v) => { if (v) h.log.push("error " + v); },
    setEmail: () => {}, setPw: () => {},
    onAdded: (r) => h.log.push("added " + r.uid),
    onCancel: () => h.log.push("closed"),
    signInError: () => "wrong",
    dropCopy: (uid) => h.log.push("dropped " + uid),
    enrolWithPassword: (email, pw, wanted) => {
      h.wanted = wanted;
      return new Promise((res, rej) => { h.land = res; h.refuse = rej; });
    },
  });
  return h;
}

describe("Add someone's answer", () => {
  it("in time, it is what is added", async () => {
    const h = form();
    h.fn.submit();
    h.land({ uid: "ben", email: "b@x.es" });
    await flush();
    expect(h.log).toEqual(["busy", "not busy", "added ben"]);
  });
  it("after Cancel, nobody is added, and the sign-in on its way is told it is not wanted", async () => {
    const h = form();
    h.fn.submit();
    expect(h.wanted()).toBe(true);
    h.fn.cancel();
    expect(h.wanted()).toBe(false);
    h.land(null);
    await flush();
    expect(h.log).toEqual(["busy", "not busy", "closed"]);
  });
  // The vault asks `wanted` before it makes the copy of their sign-in, and the copy
  // takes a moment: a Cancel in that moment left it on the device, of somebody no
  // list on it names.
  it("after Cancel pressed while their copy was being written, the copy goes again", async () => {
    const h = form();
    h.fn.submit();
    h.fn.cancel();
    h.land({ uid: "ben", email: "b@x.es" });
    await flush();
    expect(h.log).toEqual(["busy", "not busy", "closed", "dropped ben"]);
  });
  it("an error after Cancel is said to nobody", async () => {
    const h = form();
    h.fn.submit();
    h.fn.cancel();
    h.refuse(new Error("network"));
    await flush();
    expect(h.log).toEqual(["busy", "not busy", "closed"]);
  });
  it("the second press's answer is its own: the first, called off, changes nothing under it", async () => {
    const h = form();
    h.fn.submit();
    const first = h.land;
    h.fn.cancel();
    h.fn.submit();
    const second = h.land;
    first({ uid: "ben", email: "b@x.es" });
    await flush();
    expect(h.log).toEqual(["busy", "not busy", "closed", "busy", "dropped ben"]);
    second({ uid: "ana", email: "a@x.es" });
    await flush();
    expect(h.log.slice(5)).toEqual(["not busy", "added ana"]);
  });
});
