import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { SCOOTER_LOGOS, scooterLogo } from "../js/scooter-logos.js";

const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

test("scooter selectors use brand logo pills and drop charge-time labels", () => {
  assert.equal(scooterLogo("gt06").label, "EOEOTWO GT06");
  assert.equal(scooterLogo("navee").label, "NAVEE GT3 Max");
  assert.equal(scooterLogo("v40").label, "5th Wheel V40 Pro");
  for (const id of ["gt06", "navee", "v40"]) {
    assert.match(SCOOTER_LOGOS[id].svg, /currentColor/);
    assert.match(SCOOTER_LOGOS[id].svg, /<svg /);
    assert.doesNotMatch(SCOOTER_LOGOS[id].svg, /<image|href=/);
  }
  assert.match(app, /scooterPickHtml\("scooterId"/);
  assert.match(app, /scooterPickHtml\("spareScooterId"/);
  assert.match(app, /This scooter/);
  assert.doesNotMatch(app, /hr full/);
  assert.doesNotMatch(app, /<select data-setting="scooterId"/);
  assert.doesNotMatch(app, /<select data-setting="spareScooterId"/);
  assert.match(css, /\.scooter-logos/);
  assert.match(css, /\.scooter-logo\.on/);
  assert.match(css, /min-height: 32px/);
  assert.match(sw, /js\/scooter-logos\.js/);
  assert.match(sw, /walnut-shell-v44/);
});
