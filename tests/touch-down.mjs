// Phone 8-way rocker: one pad, eight directions, held while touched,
// released on touchend/touchcancel, and a follow-up click does not
// step the menu again. Both phone viewports. Touch emulation, not a physical phone.
import { createRequire } from "node:module";
import fs from "fs";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright-core")); }
catch { ({ chromium } = require("/tmp/review/node_modules/playwright-core")); }

const URL = process.env.SSURL || "https://sanyziahj.github.io/station-strike/?ssdbg";
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const failures = [];
const ok = (c, m) => {
  if (c) pass++;
  else { fail++; failures.push(m); }
  console.log((c ? "PASS " : "FAIL ") + m);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function covers(b, c) {
  return b.x < c.x + c.w - 0.5 && b.x + b.w > c.x + 0.5 && b.y < c.y + c.h - 0.5 && b.y + b.h > c.y + 0.5;
}

async function readLayout(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById("game").getBoundingClientRect();
    const c = { x: canvas.x, y: canvas.y, w: canvas.width, h: canvas.height };
    const rockEl = document.getElementById("srup-rock");
    const rr = rockEl && rockEl.getBoundingClientRect();
    const rock = rr && {
      x: rr.x, y: rr.y, w: rr.width, h: rr.height,
      label: rockEl.getAttribute("aria-label") || "",
    };
    const arrows = [...document.querySelectorAll("#srup-rock .srup-ar")].map((e) => ({
      t: e.textContent,
      on: e.classList.contains("on"),
    }));
    const hidden = ["up", "down", "left", "right"].map((k) => {
      const e = document.querySelector('[data-b="' + k + '"]');
      const r = e && e.getBoundingClientRect();
      return {
        k,
        parent: e && e.parentElement && e.parentElement.id,
        w: r ? r.width : -1,
        h: r ? r.height : -1,
      };
    });
    const menuBtns = [...document.querySelectorAll("#srml-menu .srml-b, #srml-menu [data-srml]")].filter((e) => e.offsetParent).map((e) => {
      const r = e.getBoundingClientRect();
      return { t: (e.dataset.srml || e.dataset.b || e.textContent || "").trim().toLowerCase(), x: r.x, y: r.y, w: r.width, h: r.height };
    });
    return {
      c,
      rock,
      arrows,
      hidden,
      menuBtns,
      coarse: matchMedia("(pointer:coarse)").matches,
      srml: document.documentElement.classList.contains("srml"),
      srup: document.documentElement.classList.contains("srup"),
      cross: !!document.querySelector("#srml-dir.cross"),
      state: window.__SS && window.__SS.G ? window.__SS.G.state : null,
    };
  });
}

function sector(rock, name) {
  const cx = rock.x + rock.w / 2;
  const cy = rock.y + rock.h / 2;
  const k = rock.w * 0.32;
  const d = {
    up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
    upright: [1, -1], downright: [1, 1], upleft: [-1, -1], downleft: [-1, 1],
  }[name];
  const len = Math.hypot(d[0], d[1]);
  return { x: cx + (d[0] / len) * k, y: cy + (d[1] / len) * k };
}

function lit(layout) {
  return (layout.arrows || []).filter((a) => a.on).map((a) => a.t).sort();
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
  });

  for (const [w, h] of [[390, 844], [844, 390]]) {
    const O = w < h ? "upright" : "sideways";
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    await ctx.addInitScript(() => {
      window.__SS_DEBUG = true;
      try {
        localStorage.clear();
        localStorage.setItem("sr-ss-progress", JSON.stringify({ u: 6, c: [true, true, true, true, true, true], done: true }));
      } catch (e) {}
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !/favicon|404/.test(m.text())) errs.push("console: " + m.text());
    });
    await page.goto(URL);
    await page.waitForFunction(() => window.__SS && window.__SS.G && window.__SS.G.state === "menu" && document.getElementById("srup-rock"));
    await sleep(250);

    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y, id: 1 }],
    });

    let L = await readLayout(page);
    ok(L.srml && L.coarse && L.srup, O + ": phone layer active");
    ok(!!L.rock && L.rock.label === "8-way direction pad", O + ": one 8-way rocker (" + (L.rock && L.rock.label) + ")");
    ok(!L.cross, O + ": the four-arrow cross is not the pad");
    ok(L.rock.w >= 96 && L.rock.h >= 96 && Math.abs(L.rock.w - L.rock.h) < 4, O + ": rocker is one square pad (" + Math.round(L.rock.w) + "x" + Math.round(L.rock.h) + ")");
    ok(L.hidden.length === 4 && L.hidden.every((d) => d.parent === "srup-hid" && d.w < 2 && d.h < 2), O + ": the four old arrow buttons are hidden");
    ok(L.state === "menu", O + ": menu is up for up/down nav (" + L.state + ")");
    for (const name of ["ok", "back"]) {
      ok(L.menuBtns.some((b) => b.t === name || b.t.includes(name)), O + ": " + name + " is on the panel");
    }

    const rockInside = L.rock.x >= -0.5 && L.rock.y >= -0.5 && L.rock.x + L.rock.w <= w + 0.5 && L.rock.y + L.rock.h <= h + 0.5;
    ok(rockInside, O + ": rocker fully on screen");
    ok(!covers(L.rock, L.c), O + ": rocker does not cover the canvas");
    if (w < h) ok(L.rock.y >= L.c.y + L.c.h - 1, O + ": rocker sits under the screen");
    else ok(L.rock.x + L.rock.w <= L.c.x + 0.5 || L.rock.x >= L.c.x + L.c.w - 0.5, O + ": rocker stays in the side gutter");

    const menuI = () => page.evaluate(() => window.__SS.menu.i);
    const nItems = 3;
    const downPt = sector(L.rock, "down");
    const before = await menuI();
    await touch("touchStart", downPt.x, downPt.y);
    await sleep(80);
    const pressed = await menuI();
    let heldLayout = await readLayout(page);
    ok(pressed === (before + 1) % nItems, O + ": DOWN pressed moves the menu once (" + before + " -> " + pressed + ")");
    ok(lit(heldLayout).join(",") === "▼", O + ": DOWN stays held after the press (" + lit(heldLayout).join(",") + ")");
    await sleep(280);
    const still = await menuI();
    heldLayout = await readLayout(page);
    ok(still === pressed, O + ": holding DOWN does not repeat or double-fire (" + still + ")");
    ok(lit(heldLayout).join(",") === "▼", O + ": DOWN is still held");
    await page.screenshot({ path: `${OUT}/phone-rocker-${O}-held.png` });

    await touch("touchEnd");
    await sleep(80);
    heldLayout = await readLayout(page);
    ok(lit(heldLayout).length === 0, O + ": touchend releases DOWN");
    ok((await menuI()) === pressed, O + ": touchend does not move the menu again");

    const clickOnly = await page.evaluate(({ x, y }) => {
      const el = document.getElementById("srup-rock");
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }));
      return true;
    }, downPt);
    ok(clickOnly, O + ": follow-up click dispatched");
    await sleep(200);
    ok((await menuI()) === pressed, O + ": follow-up click does not double-fire (" + (await menuI()) + ")");
    ok(lit(await readLayout(page)).length === 0, O + ": follow-up click does not leave a direction held");

    const b2 = await menuI();
    await touch("touchStart", downPt.x, downPt.y);
    await sleep(80);
    const mid = await menuI();
    ok(mid === (b2 + 1) % nItems, O + ": second DOWN press moves once (" + b2 + " -> " + mid + ")");
    ok(lit(await readLayout(page)).join(",") === "▼", O + ": DOWN held before cancel");
    await touch("touchCancel");
    await sleep(80);
    ok(lit(await readLayout(page)).length === 0, O + ": touchcancel releases DOWN");
    await sleep(180);
    ok((await menuI()) === mid, O + ": touchcancel does not fire an extra menu step");

    const upPt = sector((await readLayout(page)).rock, "up");
    const bu = await menuI();
    await touch("touchStart", upPt.x, upPt.y);
    await sleep(90);
    const au = await menuI();
    await touch("touchEnd");
    await sleep(60);
    ok(au === (bu + nItems - 1) % nItems, O + ": UP moves the menu the other way (" + bu + " -> " + au + ")");

    const diagPt = sector((await readLayout(page)).rock, "downright");
    const bd = await menuI();
    await touch("touchStart", diagPt.x, diagPt.y);
    await sleep(90);
    const ad = await menuI();
    const diagLit = lit(await readLayout(page));
    await touch("touchEnd");
    await sleep(60);
    ok(ad === (bd + 1) % nItems, O + ": down-right steps the menu once (" + bd + " -> " + ad + ")");
    ok(diagLit.length === 2 && diagLit.includes("▼") && diagLit.includes("▶"), O + ": down-right lights down and right together (" + diagLit.join(",") + ")");

    const bk = await menuI();
    await page.keyboard.down("ArrowDown");
    await sleep(80);
    const ak = await menuI();
    await page.keyboard.up("ArrowDown");
    await sleep(120);
    ok(ak === (bk + 1) % nItems, O + ": ArrowDown still steps the menu once (" + bk + " -> " + ak + ")");
    ok((await menuI()) === ak, O + ": holding ArrowDown does not repeat");

    await page.screenshot({ path: `${OUT}/phone-rocker-${O}.png` });
    ok(!errs.length, O + ": no console errors " + errs.join(" | "));
    await ctx.close();
  }

  await browser.close();
  console.log("RESULT touch-down " + pass + "/" + (pass + fail));
  if (fail) {
    console.log(failures.map((m) => " - " + m).join("\n"));
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
