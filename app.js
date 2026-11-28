"use strict";
// Imposter: pass-the-phone party word game. Everything stays on this device.

const KEY = { settings: "imp.settings", custom: "imp.custom", used: "imp.used", round: "imp.round" };
const APP_VERSION = "1.7";   // shown in the setup footer; bump with sw.js VERSION and the ?v= in index.html
const MIN_P = 3, MAX_P = 20;
const TIMERS = [0, 60, 120, 180, 300, 480, 600];

// ---------- storage ----------
function load(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function drop(k) { try { localStorage.removeItem(k); } catch (e) {} }

// ---------- word data ----------
function parseList(text) {
  // "Word=hint, Word2" or one per line; "=" separates the optional hint.
  const out = [], seen = new Set();
  String(text || "").split(/[\n,]/).forEach(part => {
    const i = part.indexOf("=");
    const w = (i < 0 ? part : part.slice(0, i)).trim().replace(/\s+/g, " ");
    const h = i < 0 ? "" : part.slice(i + 1).trim().replace(/\s+/g, " ");
    if (!w || w.length > 60) return;
    const k = w.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k); out.push({ w, h: h.slice(0, 60) });
  });
  return out;
}
const BUILT = Object.keys(BUILTIN).map(name => ({ key: "b:" + name, name, words: parseList(BUILTIN[name]), builtin: true }));

function defaults() {
  return { names: ["Player 1", "Player 2", "Player 3", "Player 4"], impMode: "fixed", impCount: 1,
    cats: ["b:Animals", "b:Food", "b:Places", "b:Jobs", "b:Sports"], hint: true, timer: 180,
    randomStart: true, reveal: "hold" };
}
let S = Object.assign(defaults(), load(KEY.settings, {}));
let CUSTOM = load(KEY.custom, []);
function saveS() { save(KEY.settings, S); }
function saveCustom() { save(KEY.custom, CUSTOM); }
function allCats() {
  return BUILT.concat(CUSTOM.map(c => ({ key: "c:" + c.id, name: c.name, words: c.words || [], builtin: false })));
}
function catByKey(k) { return allCats().find(c => c.key === k); }
function selectedCats() { return allCats().filter(c => S.cats.includes(c.key) && c.words.length); }
function maxImp(n) { return n; }   // any number, from none to everyone

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  kids.flat(9).forEach(c => { if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return el;
}
const $app = document.getElementById("app");
const $modal = document.getElementById("modal");
function rnd(n) {
  if (window.crypto && crypto.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
  return Math.floor(Math.random() * n);
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fmt(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
function toggle(on, onclick, id) { return h("button", { class: "sw" + (on ? " on" : ""), role: "switch", "aria-checked": on ? "true" : "false", onclick, id }); }
function names() { return S.names.map((n, i) => (String(n || "").trim() || "Player " + (i + 1))); }

// ---------- views ----------
let view = "setup";
let R = load(KEY.round, null);          // the round in progress (persisted)
let revealing = false;                  // a player is looking at the reveal card (never persisted)
let shown = false, seenOnce = false;
if (R && R.phase) view = "game";

function render() {
  hideRole();
  hideRole = () => {}; shown = false;
  const y = window.scrollY;
  $app.innerHTML = "";
  if (view === "setup") renderSetup();
  else if (view === "cats") renderCats();
  else if (view === "game") renderGame();
  trap();
  // Same screen redrawn (an option picked): keep the scroll position. New screen: start at the top.
  const key = view + "|" + (R ? R.phase + R.cur : "") + "|" + revealing;
  window.scrollTo(0, key === lastKey ? y : 0);
  lastKey = key;
}
let lastKey = "";

function renderSetup() {
  const n = S.names.length, mi = maxImp(n);
  if (S.impCount > mi) S.impCount = mi;
  const cats = selectedCats();
  const words = cats.reduce((a, c) => a + c.words.length, 0);
  $app.append(
    h("h1", null, "Imp", h("span", null, "o"), "ster"),
    h("p", { class: "sub" }, "Pass the phone. Everyone gets the secret word except the imposter."),

    h("section", { class: "card", id: "playersCard" },
      h("div", { class: "row between" }, h("h2", null, "Players"),
        h("div", { class: "stepper" },
          h("button", { class: "icon", id: "pMinus", "aria-label": "fewer players", disabled: n <= MIN_P, onclick: () => { S.names.pop(); saveS(); render(); } }, "−"),
          h("span", { class: "val", id: "pCount" }, n),
          h("button", { class: "icon", id: "pPlus", "aria-label": "more players", disabled: n >= MAX_P, onclick: () => { S.names.push("Player " + (S.names.length + 1)); saveS(); render(); } }, "+"))),
      h("div", { class: "names", id: "names" }, S.names.map((nm, i) =>
        h("div", { class: "row" },
          h("input", { type: "text", value: nm, maxlength: 24, "aria-label": "Player " + (i + 1) + " name", placeholder: "Player " + (i + 1),
            onfocus: e => e.target.select(), oninput: e => { S.names[i] = e.target.value; saveS(); } }),
          h("button", { class: "x", "aria-label": "remove", disabled: n <= MIN_P, onclick: () => { S.names.splice(i, 1); saveS(); render(); } }, "✕"))))),

    h("section", { class: "card" },
      h("div", { class: "row between" }, h("h2", null, "Imposters"),
        h("div", { class: "seg" },
          h("button", { class: S.impMode === "fixed" ? "on" : "", onclick: () => { S.impMode = "fixed"; saveS(); render(); } }, "Set"),
          h("button", { id: "impRandom", class: S.impMode === "random" ? "on" : "", onclick: () => { S.impMode = "random"; saveS(); render(); } }, "Random"))),
      h("div", { class: "row center-row" },
        h("div", { class: "stepper" },
          h("button", { class: "icon", id: "iMinus", disabled: S.impMode === "random" || S.impCount <= 0, onclick: () => { S.impCount--; saveS(); render(); } }, "−"),
          h("span", { class: "val", id: "iCount" }, S.impMode === "random" ? "?" : S.impCount),
          h("button", { class: "icon", id: "iPlus", disabled: S.impMode === "random" || S.impCount >= mi, onclick: () => { S.impCount++; saveS(); render(); } }, "+"))),
      h("p", { class: "summary" }, S.impMode === "random" ? "A secret number from none to all " + mi + ", revealed at the end." : S.impCount === 0 ? "No imposter this time (they won't know that)." : S.impCount === n ? "Everyone is an imposter!" : S.impCount + " of " + n + " players.")),

    h("section", { class: "card" },
      h("div", { class: "row between" }, h("h2", null, "Categories"),
        h("button", { class: "link", id: "editCats", onclick: () => { view = "cats"; render(); } }, "Choose / edit")),
      cats.length
        ? h("div", { class: "chips" }, cats.slice(0, 12).map(c => h("span", { class: "chip on" }, c.name)), cats.length > 12 ? h("span", { class: "chip" }, "+" + (cats.length - 12)) : null)
        : h("p", { class: "summary", style: "color:var(--red)" }, "Pick at least one category."),
      h("p", { class: "summary" }, words + " words in play.")),

    h("section", { class: "card" },
      h("h2", null, "Options"),
      h("div", { class: "toggle" }, h("div", { class: "lbl" }, h("b", null, "Imposter hint"), h("small", null, "The imposter gets one loose clue word")),
        toggle(S.hint, () => { S.hint = !S.hint; saveS(); render(); }, "hintSw")),
      h("div", { class: "toggle" }, h("div", { class: "lbl" }, h("b", null, "Random starting player"), h("small", null, "Otherwise player 1 starts")),
        toggle(S.randomStart, () => { S.randomStart = !S.randomStart; saveS(); render(); }, "startSw")),
      h("div", { class: "toggle" }, h("div", { class: "lbl" }, h("b", null, "Reveal by"), h("small", null, S.reveal === "hold" ? "Press and hold the card" : "Tap to show, tap to hide")),
        h("div", { class: "seg" },
          h("button", { class: S.reveal === "hold" ? "on" : "", onclick: () => { S.reveal = "hold"; saveS(); render(); } }, "Hold"),
          h("button", { class: S.reveal === "tap" ? "on" : "", onclick: () => { S.reveal = "tap"; saveS(); render(); } }, "Tap"))),
      h("div", { style: "padding-top:10px;border-top:1px solid var(--line)" },
        h("div", { class: "lbl", style: "margin:4px 0 8px" }, h("b", null, "Discussion timer")),
        h("div", { class: "seg", id: "timerSeg" }, TIMERS.map(t =>
          h("button", { class: S.timer === t ? "on" : "", onclick: () => { S.timer = t; saveS(); render(); } }, t ? t / 60 + " min" : "Off"))))),

    h("button", { class: "btn", id: "startBtn", disabled: !cats.length, onclick: startRound }, "Start game"),
    h("button", { class: "link", style: "width:100%", onclick: showRules }, "How to play"),
    h("p", { class: "footer" }, "No ads, no accounts. Works offline. Settings stay on this phone.", h("br"), h("span", { id: "appVersion" }, "Version " + APP_VERSION))
  );
}

function showRules() {
  openModal(h("div", null,
    h("h2", null, "How to play"),
    h("ol", { class: "list" },
      h("li", null, "Pass the phone around. Each player holds the card to see their secret word, then hides it and passes on."),
      h("li", null, "Everyone gets the same word, except the imposter, who only gets a hint (if hints are on)."),
      h("li", null, "Going round, each player says one word or short clue about the secret word. Don't make it too obvious!"),
      h("li", null, "Discuss and vote on who the imposter is. Then reveal."),
      h("li", null, "The imposter wins if they are not caught, or if they guess the word.")),
    h("button", { class: "btn", onclick: closeModal }, "Got it")));
}

// ---------- categories ----------
function renderCats() {
  const cats = allCats();
  const item = c => h("div", { class: "item" },
    h("button", { class: "check" + (S.cats.includes(c.key) ? " on" : ""), "aria-label": "select " + c.name, "data-cat": c.key,
      onclick: () => { S.cats = S.cats.includes(c.key) ? S.cats.filter(k => k !== c.key) : S.cats.concat(c.key); saveS(); render(); } },
      S.cats.includes(c.key) ? "✓" : ""),
    h("div", { class: "name", onclick: () => { S.cats = S.cats.includes(c.key) ? S.cats.filter(k => k !== c.key) : S.cats.concat(c.key); saveS(); render(); } },
      c.name, h("small", null, c.words.length + " words")),
    c.builtin
      ? h("button", { class: "link", onclick: () => editCat(null, c) }, "Copy")
      : h("button", { class: "link", "data-edit": c.key, onclick: () => editCat(CUSTOM.find(x => "c:" + x.id === c.key)) }, "Edit"));
  $app.append(
    h("div", { class: "top" }, h("button", { class: "back", id: "catsBack", onclick: () => { view = "setup"; render(); } }, "‹ Done"), h("div", { class: "grow" }),
      h("button", { class: "link", onclick: () => { S.cats = cats.map(c => c.key); saveS(); render(); } }, "All"),
      h("button", { class: "link", onclick: () => { S.cats = []; saveS(); render(); } }, "None")),
    h("h1", null, "Categories"),
    h("p", { class: "sub" }, S.cats.length + " selected. Words don't repeat until every word in your picks has been used."),
    h("section", { class: "card" }, h("h2", null, "Your categories"),
      CUSTOM.length ? h("div", { class: "catlist" }, cats.filter(c => !c.builtin).map(item)) : h("p", { class: "summary" }, "Make your own, with your own words and hints."),
      h("button", { class: "btn small", id: "newCat", onclick: () => editCat(null) }, "+ New category")),
    h("section", { class: "card" }, h("h2", null, "Built in"), h("div", { class: "catlist" }, cats.filter(c => c.builtin).map(item))),
    h("button", { class: "btn ghost small", onclick: () => { drop(KEY.used); toast("Word history cleared"); } }, "Reset word history"),
    h("button", { class: "btn", onclick: () => { view = "setup"; render(); } }, "Done")
  );
}

function editCat(cat, copyFrom) {
  const isNew = !cat;
  const src = cat || (copyFrom ? { name: copyFrom.name + " (mine)", words: copyFrom.words } : { name: "", words: [] });
  const text = src.words.map(x => x.h ? x.w + " = " + x.h : x.w).join("\n");
  const name = h("input", { type: "text", id: "catName", value: src.name, maxlength: 40, placeholder: "Category name" });
  const area = h("textarea", { id: "catWords", placeholder: "One word per line.\nAdd a hint after an equals sign:\n\nPizza = slice\nTaco = crunch\nSushi" });
  area.value = text;
  const err = h("p", { class: "summary", style: "color:var(--red)" });
  openModal(h("div", null,
    h("h2", null, isNew ? "New category" : "Edit category"),
    name,
    h("p", { class: "summary" }, "Words, one per line. Optional hint for the imposter after =  (e.g. Pizza = slice)."),
    area, err,
    h("button", { class: "btn", id: "catSave", onclick: () => {
      const nm = name.value.trim(), words = parseList(area.value);
      if (!nm) { err.textContent = "Give it a name."; return; }
      if (words.length < 2) { err.textContent = "Add at least 2 words."; return; }
      if (isNew) {
        const id = Date.now().toString(36) + rnd(1e6).toString(36);
        CUSTOM.push({ id, name: nm, words });
        S.cats = S.cats.concat("c:" + id); saveS();
      } else { cat.name = nm; cat.words = words; }
      saveCustom(); closeModal(); render();
    } }, "Save"),
    !isNew ? h("button", { class: "btn red small", onclick: () => {
      if (!confirm("Delete \"" + cat.name + "\"?")) return;
      CUSTOM = CUSTOM.filter(x => x !== cat); S.cats = S.cats.filter(k => k !== "c:" + cat.id);
      saveCustom(); saveS(); closeModal(); render();
    } }, "Delete category") : null,
    h("button", { class: "btn ghost small", onclick: closeModal }, "Cancel")));
}

// ---------- modal / toast ----------
function openModal(content) { $modal.innerHTML = ""; $modal.append(h("div", { class: "sheet" }, content)); $modal.classList.remove("hidden"); }
function closeModal() { $modal.classList.add("hidden"); $modal.innerHTML = ""; }
$modal.addEventListener("click", e => { if (e.target === $modal) closeModal(); });
function toast(t) {
  const el = h("div", { style: "position:fixed;left:50%;bottom:30px;transform:translateX(-50%);background:#ffd60a;color:#0a0a0b;font-weight:700;padding:12px 18px;border-radius:12px;z-index:20" }, t);
  document.body.append(el); setTimeout(() => el.remove(), 1800);
}

// ---------- round ----------
function pickWord() {
  const cats = selectedCats();
  let used = load(KEY.used, {});
  let pool = [];
  const build = () => { pool = []; cats.forEach(c => { const u = new Set(used[c.key] || []); c.words.forEach(x => { if (!u.has(x.w.toLowerCase())) pool.push({ c, x }); }); }); };
  build();
  let reset = false;
  if (!pool.length) { cats.forEach(c => delete used[c.key]); build(); reset = true; }
  const p = pool[rnd(pool.length)];
  (used[p.c.key] = used[p.c.key] || []).push(p.x.w.toLowerCase());
  save(KEY.used, used);
  return { word: p.x.w, hint: p.x.h, cat: p.c.name, reset };
}

function startRound() {
  const nm = names(), n = nm.length;
  if (!selectedCats().length) return;
  const count = S.impMode === "random" ? rnd(n + 1) : Math.max(0, Math.min(S.impCount, n));
  const imps = shuffle([...Array(n).keys()]).slice(0, count).sort((a, b) => a - b);
  const w = pickWord();
  R = { names: nm, word: w.word, hint: w.hint, cat: w.cat, imps, cur: 0, phase: "pass",
        starter: S.randomStart ? rnd(n) : 0, useHint: S.hint, timer: S.timer, left: S.timer, end: 0, reset: w.reset };
  save(KEY.round, R);
  view = "game"; revealing = false; seenOnce = false;
  wake();
  render();
  if (w.reset) toast("Every word used: starting the list again");
}
function saveR() { save(KEY.round, R); }
function endGame() { stopTick(); R = null; drop(KEY.round); view = "setup"; release(); render(); }

function renderGame() {
  if (!R) { view = "setup"; return renderSetup(); }
  const n = R.names.length;
  const bar = h("div", { class: "progress" }, h("i", { style: "width:" + Math.round(100 * R.cur / n) + "%" }));
  const quit = h("div", { class: "top" }, h("button", { class: "back", id: "quitBtn", onclick: askQuit }, "✕ Quit"), h("div", { class: "grow" }),
    h("span", { class: "pill" }, R.phase === "pass" ? "Player " + (R.cur + 1) + " of " + n : R.phase === "result" ? "Results" : "Discuss"));

  if (R.phase === "pass" && !revealing) {
    const who = R.names[R.cur];
    $app.append(quit, bar, h("div", { class: "screen" },
      h("p", { class: "muted" }, "Pass the phone to"),
      h("div", { class: "huge", id: "passName" }, who),
      h("p", { class: "muted" }, "Make sure nobody else can see the screen."),
      h("button", { class: "btn", id: "imBtn", style: "margin-top:30px", onclick: () => { revealing = true; seenOnce = false; render(); } }, "I'm " + who)));
    return;
  }
  if (R.phase === "pass" && revealing) {
    const who = R.names[R.cur];
    const card = h("div", { class: "reveal", id: "card" });
    const done = h("button", { class: "btn", id: "doneBtn", disabled: true, onclick: () => {
      hideRole(); revealing = false; R.cur++;
      if (R.cur >= n) { R.phase = "discuss"; }
      saveR(); render();
    } }, R.cur + 1 >= n ? "Hide & finish" : "Hide & pass on");
    const idle = () => { card.className = "reveal"; card.innerHTML = "";
      card.append(h("div", { class: "finger" }, "👆"), h("div", { class: "big" }, who), h("div", { class: "hint" }, S.reveal === "hold" ? "Press and hold to see your word" : "Tap to see your word"));
      done.disabled = !seenOnce; done.classList.toggle("hidden", !seenOnce); };
    const show = () => {
      if (shown) return; shown = true; seenOnce = true;
      try { navigator.vibrate && navigator.vibrate(18); } catch (e) {}
      const imp = R.imps.includes(R.cur);
      card.className = "reveal shown" + (imp ? " imp" : ""); card.innerHTML = "";
      if (imp) {
        card.append(h("div", { class: "pill" }, "Shh..."), h("div", { class: "huge imp-title", id: "roleText" }, "You are the imposter"));
        if (R.useHint) {
          card.append(h("div", { class: "hint", style: "margin-top:14px" }, "Your hint"), h("div", { class: "big", id: "hintText" }, R.hint || R.cat));
          if (!R.hint) card.append(h("div", { class: "hint" }, "(the category)"));
        }
        else card.append(h("div", { class: "hint", style: "margin-top:14px" }, "No hint. Listen and blend in!"));
      } else {
        card.append(h("div", { class: "pill" }, R.cat), h("div", { class: "hint", style: "margin-top:12px" }, "The secret word is"), h("div", { class: "huge", id: "roleText" }, R.word));
      }
      card.append(h("div", { class: "hint", style: "margin-top:16px" }, S.reveal === "hold" ? "Let go to hide" : "Tap to hide"));
      done.classList.add("hidden");
    };
    hideRole = () => { if (!shown) return; shown = false; idle(); };
    if (S.reveal === "hold") {
      card.addEventListener("pointerdown", e => { e.preventDefault(); try { card.setPointerCapture(e.pointerId); } catch (x) {} show(); });
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(ev => card.addEventListener(ev, () => hideRole()));
    } else {
      card.addEventListener("click", () => shown ? hideRole() : show());
    }
    card.addEventListener("contextmenu", e => e.preventDefault());
    shown = false; idle();
    $app.append(quit, bar, h("p", { class: "center muted", style: "margin:4px 0" }, "Only " + who + " should look"), card, done);
    return;
  }
  if (R.phase === "discuss") {
    const starter = R.names[R.starter];
    const t = h("div", { class: "timer", id: "timer" });
    const bits = [quit, h("div", { class: "screen" },
      h("p", { class: "muted" }, "Everyone has their word."),
      h("div", { class: "big", id: "starter" }, starter + " starts"),
      h("p", { class: "muted" }, "Go round, each giving one clue. Then vote on the imposter."))];
    if (R.timer) {
      const pp = h("button", { class: "btn ghost", id: "timerBtn", onclick: () => {
        if (R.end) { R.left = Math.max(0, (R.end - Date.now()) / 1000); R.end = 0; }
        else { if (R.left <= 0) R.left = R.timer; R.end = Date.now() + R.left * 1000; R.beeped = false; }
        saveR(); paint();
      } });
      const more = h("button", { class: "btn ghost small", onclick: () => { if (R.end) R.end += 30000; else R.left += 30; R.beeped = false; saveR(); paint(); } }, "+30 seconds");
      const paint = () => {
        const left = R.end ? (R.end - Date.now()) / 1000 : R.left;
        t.textContent = left <= 0 ? "Time's up!" : fmt(left);
        t.classList.toggle("low", left <= 10);
        pp.textContent = R.end ? "Pause" : (R.left === R.timer ? "Start timer" : left <= 0 ? "Restart timer" : "Resume");
        if (R.end && left <= 0) { R.end = 0; R.left = 0; saveR(); if (!R.beeped) { R.beeped = true; saveR(); alarm(); } pp.textContent = "Restart timer"; }
      };
      bits[1].append(t, pp, more);
      paint(); startTick(paint);
    }
    bits.push(h("button", { class: "btn red", id: "revealBtn", onclick: () => {
      openModal(h("div", null, h("h2", null, "Reveal the imposter?"), h("p", null, "Make sure everyone has voted."),
        h("button", { class: "btn red", id: "revealYes", onclick: () => { closeModal(); stopTick(); R.phase = "result"; saveR(); render(); } }, "Reveal"),
        h("button", { class: "btn ghost small", onclick: closeModal }, "Not yet")));
    } }, "Reveal imposter"));
    $app.append(...bits);
    return;
  }
  if (R.phase === "result") {
    const imps = R.imps.map(i => R.names[i]);
    $app.append(quit, h("div", { class: "screen" },
      h("p", { class: "muted" }, !imps.length ? "Surprise!" : imps.length === n ? "Surprise! Everyone was an imposter" : imps.length > 1 ? "The " + imps.length + " imposters were" : "The imposter was"),
      h("div", { class: "huge imp-title", id: "impNames", "data-count": imps.length },
        !imps.length ? "No imposter" : imps.length === n ? "All " + n + " of you" : imps.join(" & ")),
      !imps.length ? h("p", { class: "muted" }, "Everyone had the real word.") : null,
      h("p", { class: "muted", style: "margin-top:22px" }, imps.length === n ? "Nobody had the word. It was" : "The word was"),
      h("div", { class: "big", id: "wordText" }, R.word),
      h("p", null, h("span", { class: "pill" }, R.cat), R.useHint ? h("span", { class: "pill", style: "margin-left:6px" }, "Hint: " + (R.hint || R.cat)) : null),
      h("button", { class: "btn", id: "againBtn", style: "margin-top:24px", onclick: startRound }, "Play again"),
      h("button", { class: "btn ghost", id: "setupBtn", onclick: endGame }, "Change settings")));
  }
}
let hideRole = () => {};

function askQuit() {
  openModal(h("div", null, h("h2", null, "Quit this round?"), h("p", null, "Back to the settings. The word stays secret."),
    h("button", { class: "btn red", id: "quitYes", onclick: () => { closeModal(); endGame(); } }, "Quit round"),
    h("button", { class: "btn ghost small", onclick: closeModal }, "Keep playing")));
}

// ---------- timer, sound, screen ----------
let tickId = 0;
function startTick(fn) { stopTick(); tickId = setInterval(fn, 250); }
function stopTick() { clearInterval(tickId); tickId = 0; }
function alarm() {
  try { navigator.vibrate && navigator.vibrate([400, 150, 400, 150, 400]); } catch (e) {}
  try {
    const A = window.AudioContext || window.webkitAudioContext; const ctx = new A();
    [0, .45, .9].forEach(t => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(.4, ctx.currentTime + t + .02);
      g.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + t + .35); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + .4); });
  } catch (e) {}
}
let lock = null;
async function wake() { try { if ("wakeLock" in navigator && !lock) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => lock = null); } } catch (e) {} }
function release() { try { lock && lock.release(); } catch (e) {} lock = null; }

// Never leave a role on screen when the page is hidden (app switcher, lock screen).
document.addEventListener("visibilitychange", () => { if (document.hidden) hideRole(); else if (view === "game") wake(); });
window.addEventListener("blur", () => hideRole());
window.addEventListener("pagehide", () => hideRole());

// ---------- back button ----------
function trap() { if (view !== "setup" && !(history.state && history.state.imp)) history.pushState({ imp: 1 }, ""); }
window.addEventListener("popstate", () => {
  hideRole();
  if (!$modal.classList.contains("hidden")) { closeModal(); trap(); return; }
  if (view === "cats") { view = "setup"; render(); return; }
  if (view === "game") {
    if (revealing) { revealing = false; render(); return; }   // back from the card goes to "pass the phone", role hidden
    trap(); askQuit(); return;
  }
});

// ---------- start ----------
// Updates: the worker fetches from the network first. When a new worker takes over, reload once,
// but only when it is safe: never in a round (a role could be on screen) or while editing a category.
let updatePending = false;
function safeToReload() { return view !== "game" && $modal.classList.contains("hidden"); }
function reloadIfPending() { if (updatePending && safeToReload()) { updatePending = false; location.reload(); } }
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;   // first install: nothing old on screen
    updatePending = true; reloadIfPending();
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  setInterval(reloadIfPending, 1000);
}
if (view === "game") wake();
render();
