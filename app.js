"use strict";
// My media on the phone.
const $ = (selector) => document.querySelector(selector);
const NONE = "–", STEP = 60, ON_TMDB = "https://image.tmdb.org/t/p/";
const OWNER = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "someone", REPO = `${OWNER}/media-marks`;
const KINDS = ["Films", "Series", "Anime"], STATES = { yes: "Watched", no: "Not watched", unsure: "Unsure", some: "Some episodes" };
const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const plain = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const count = (n) => n.toLocaleString("en"), many = (n, word) => `${count(n)} ${word}${n === 1 || word === "series" ? "" : "s"}`;
const bytes = (mb) => (mb >= 1e6 ? `${(mb / 1e6).toFixed(1)} TB` : mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`);
const length = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`);
const form = $("#filters"), MANY = ["spoken", "subtitles", "genre"], FILTERS = ["kind", ...MANY, "watched", "verdict", "drive"];
let titles = [], files = {}, texts = {}, videos = new Map(), verdicts = [], rounds = {}, view = "all", limit = STEP, key = null, ready = false;

function make(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) if (value === true) element.setAttribute(name, ""); else if (value !== false && value != null) element.setAttribute(name, value);
  element.append(...children.filter((child) => child != null && child !== ""));
  return element;
}
function button(text, action, attributes = {}) {
  const element = make("button", { type: "button", ...attributes }, text);
  element.addEventListener("click", () => action(element));
  return element;
}

// What is saved, on this device first
const status = { marks: "Connecting…", reviews: "Connecting…" };
const tell = (who, text) => { status[who] = text; $("#save").textContent = Object.values(status).find((one) => one !== "Saved") ?? "Saved"; };
const marks = new Marks({ repo: REPO, key: () => key, status: (text) => tell("marks", text), changed: (elsewhere) => { if (elsewhere) draw(); else total(); } });
const reviews = new Marks({ repo: REPO, key: () => key, file: "reviews", status: (text) => tell("reviews", text), changed: (elsewhere) => { if (elsewhere) draw(); } });

// Answers. A part is a film, a season, or a whole series (`all`). What was answered here counts until the laptop has taken it over (z).
const raw = (part) => {
  const one = [reviews.unsaved[part.i], reviews.books[part.i]].filter(Boolean).sort((a, b) => b.vt - a.vt)[0];
  return one && one.vt > (part.z ?? 0) ? one : null;
};
function now(part) { // {state, verdict, settled, mine}
  const here = raw(part);
  if (here?.v) return { state: here.v[0], verdict: here.v[1], settled: true, mine: true };
  const whole = part !== part.of.all && part.of.all && raw(part.of.all);
  if (whole?.v && (here || !part.h)) return { state: whole.v[0], verdict: "", settled: true, mine: false };
  if (here && part.h) return { state: "", verdict: "", settled: false, mine: false }; // taken back; the laptop knows what is left
  return { state: part.w, verdict: part.v, settled: Boolean(part.k || part.h), mine: Boolean(part.h) };
}
const before = (part) => raw(part)?.v ?? (!raw(part) && part.h ? [part.w, part.v] : null);
const judged = (part) => { const { state, settled } = now(part); return state === "yes" || (state === "some" && settled); };
const confirmed = (part) => now(part).settled && judged(part);
const verdictName = (verdict) => verdicts.find(([name]) => name === verdict)?.[1] ?? "";
const sideOf = (verdict) => (["nine", "10"].includes(verdict) ? "positive" : Object.keys(rounds).find((side) => side === verdict || rounds[side].includes(verdict)) ?? verdict);
const seasonName = (part) => (part.of.r === 0 ? "" : part.s === -1 ? "The whole series" : part.s === 0 ? "Specials"
  : part.s == null ? (part.of.p.length > 1 ? "Season not known" : "The whole series") : `Season ${part.s}`);
const about = (title) => title.t + (title.y ? ` (${title.y})` : "");
function answer(parts, state, verdict) {
  const values = {};
  for (const part of parts) values[part.i] = [state, state === "yes" || state === "some" ? verdict : ""];
  reviews.change(values, "v");
}

// Marks for the iPhone. A video that was copied to it is no longer marked.
const marked = (id) => marks.on(id), there = (id) => marks.sent(id);
const [SEASON, EPISODE, LAST, NAME, SIZE, MINUTES, QUALITY, SPOKEN, SUBTITLES, DRIVES] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
function put(ids, on) { marks.set(ids, on); total(); }
function best(some) { // of several versions of an episode the first, which suits a phone best
  const found = new Map();
  for (const file of some) { const place = file[EPISODE] == null ? file[0] : file[EPISODE]; if (!found.has(place) || marked(file[0])) found.set(place, file); }
  return [...found.values()];
}
const number = (file) => (file[EPISODE] == null ? "" : `${file[SEASON] != null ? `S${String(file[SEASON]).padStart(2, "0")}` : ""}E${String(file[EPISODE]).padStart(2, "0")}${file[LAST] && file[LAST] !== file[EPISODE] ? `-${file[LAST]}` : ""}`);
const facts = (file) => [file[QUALITY], bytes(file[SIZE]), file[MINUTES] ? length(file[MINUTES]) : "", file[SPOKEN], file[SUBTITLES] ? `subtitles: ${file[SUBTITLES]}` : "", file[DRIVES]].filter(Boolean).join(" · ");
function total() {
  const all = [...videos.keys()].filter(marked).map((id) => videos.get(id).file);
  $("#sum").textContent = !ready ? "" : all.length ? `${count(all.length)} marked, ${bytes(all.reduce((sum, file) => sum + file[SIZE], 0))}` : "0 marked";
  const drives = [...new Set(all.map((file) => file[DRIVES].split(", ")[0]))].sort(compare);
  $("#connect").textContent = drives.length ? ` on ${drives.join(", ")}` : "";
}
const boxes = new Set(); // the ticks on the screen; one can stand for a whole season
function tick(label, ids) {
  const box = make("input", { type: "checkbox", "aria-label": label });
  box.show = () => {
    const mine = ids(), on = mine.filter(marked).length, left = mine.filter((id) => !there(id));
    box.checked = on > 0 && on >= left.length; box.indeterminate = on > 0 && on < left.length;
    box.disabled = !mine.length || (!left.length && !on);
  };
  box.addEventListener("change", () => {
    const on = box.checked;
    put(on ? ids().filter((id) => !marked(id) && !there(id)) : ids().filter(marked), on);
    for (const one of boxes) if (one.isConnected) one.show(); else boxes.delete(one);
  });
  boxes.add(box); box.show();
  return box;
}

// Filters
const spread = (title, parts, value) => [...new Set(parts.map(value))].map((one) => one || NONE);
const VALUES = {
  kind: (title) => [String(title.r)],
  spoken: (title) => (title.l?.length ? title.l : [NONE]),
  subtitles: (title) => (title.u?.length ? title.u : [NONE]),
  genre: (title) => (title.g?.length ? title.g : [NONE]),
  watched: (title) => spread(title, title.p, (part) => { const { state, settled } = now(part); return settled ? state : ""; }),
  verdict: (title) => spread(title, title.p, (part) => (judged(part) ? sideOf(now(part).verdict) : "")),
  drive: (title) => (title.d?.length ? title.d : [NONE]),
};
function label(field, value) {
  if (field === "kind") return KINDS[value];
  if (field === "watched") return STATES[value] ?? "Not answered";
  if (field === "verdict") return value === NONE ? "No verdict" : verdictName(value);
  if (value === NONE) return { subtitles: "None", drive: "Not on a drive" }[field] ?? "Not known";
  return value;
}
const wanted = () => { const data = new FormData(form), found = Object.fromEntries(data); for (const field of MANY) found[field] = data.getAll(field); return found; };
const has = (want, field) => (MANY.includes(field) ? want[field]?.length > 0 : Boolean(want[field]));
const fits = (title, want, except) => want.words.every((word) => title.x.includes(word)) && FILTERS.every((field) => field === except || !has(want, field)
  || (MANY.includes(field) ? want[field].some((value) => VALUES[field](title).includes(value)) : VALUES[field](title).includes(want[field])));
function choices(want, pool) { // each list offers only what is left under the other filters
  for (const field of FILTERS) {
    const counts = new Map(), chosen = [want[field] ?? []].flat().filter(Boolean);
    for (const title of pool) if (fits(title, want, field)) for (const value of VALUES[field](title)) counts.set(value, (counts.get(value) || 0) + 1);
    for (const value of chosen) if (!counts.has(value)) counts.set(value, 0);
    const options = [...counts].sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || b[1] - a[1]).map(([value, n]) => [value, `${label(field, value)} (${count(n)})`]);
    if (MANY.includes(field)) { fillMany($(`[data-name=${field}]`), options, chosen); continue; }
    form.elements[field].replaceChildren(make("option", { value: "" }, "Any"), ...options.map(([value, text]) => make("option", { value }, text)));
    form.elements[field].value = want[field] || "";
  }
}
const SORT = {
  title: () => 0, year: (a, b) => b.y - a.y, old: (a, b) => (a.y || 9999) - (b.y || 9999),
  short: (a, b) => (a.n || 1e9) - (b.n || 1e9), large: (a, b) => (b.m || 0) - (a.m || 0), best: (a, b) => (b.o?.[1] ?? 0) - (a.o?.[1] ?? 0),
};

// The list
const stars = (title) => (title.o ? `★ ${title.o[0].toFixed(1)} IMDb${title.o[2] ? ` · ★ ${title.o[2].toFixed(2)} MyAnimeList` : ""}` : "");
const picture = (title, size) => (title.c ? make("img", { src: `${ON_TMDB}${size}${title.c}`, alt: "", loading: "lazy", decoding: "async" }) : "");
function stateOf(title) {
  const all = title.p.map(now), seen = all.filter((one) => one.settled && (one.state === "yes" || one.state === "some"));
  const thought = [...new Set(title.p.filter(judged).map((part) => now(part).verdict).filter(Boolean))];
  const words = thought.length === 1 ? verdictName(thought[0]) : "";
  if (title.r === 0 || all.length === 1) return all[0]?.settled ? [STATES[all[0].state], words].filter(Boolean).join(", ") : "";
  return seen.length ? [`${seen.length === all.length && seen.every((one) => one.state === "yes") ? "Watched" : `Watched ${seen.length} of ${all.length} seasons`}`, words].filter(Boolean).join(", ")
    : all.every((one) => one.settled && one.state === "no") ? "Not watched" : "";
}
function row(title) {
  const some = files[title.i] ?? [], single = title.r === 0;
  const short = (list) => (list?.length > 5 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : (list ?? []).join(", "));
  const seasons = title.p.filter((part) => part.n && part.s > 0).length;
  const said = make("span", { class: "said" }), chip = make("span", { class: "chip" });
  const show = () => {
    said.textContent = stateOf(title);
    const on = some.filter((file) => there(file[0])).length;
    chip.hidden = !on; chip.textContent = single || on === some.length ? "On iPhone" : `${on} on iPhone`;
  };
  const summary = make("summary", {}, make("span", { class: "cover" }, picture(title, "w92")), make("span", {}, make("span", { class: "title" }, about(title), chip), title.o ? make("span", { class: "stars" }, stars(title)) : "",
    make("span", { class: "facts" }, [KINDS[title.r].replace(/^Films$/, "Film"), seasons ? many(seasons, "season") : "", title.f > 1 ? many(title.f, single ? "version" : "video") : "", single && title.n ? length(title.n) : "", bytes(title.m), title.d.join(", ")].filter(Boolean).join(" · ")),
    make("span", { class: "facts" }, [short(title.l), title.u.length ? `subtitles: ${short(title.u)}` : "no subtitles"].filter(Boolean).join(" · ")), said));
  const details = make("details", {}, summary);
  details.addEventListener("toggle", () => { if (details.open && details.children.length === 1) details.append(inside(title, show)); });
  show();
  // for a film the tick is here; a whole series is too large for one tap, so it has one for each season
  return make("li", {}, single && some.length ? tick(`Put ${title.t} on the iPhone`, () => [(some.find((file) => marked(file[0])) ?? some[0])[0]]) : make("span"), details);
}
function fileRow(file, name) {
  return make("label", { class: "file" }, tick(name, () => [file[0]]), make("span", {}, name, there(file[0]) ? make("span", { class: "chip" }, "On iPhone") : "", make("span", { class: "facts" }, facts(file))));
}
function inside(title, changed) {
  const box = make("div", { class: "inside" }), some = files[title.i] ?? [];
  if (texts[title.i]) box.append(make("p", {}, texts[title.i]));
  if (title.r === 0) {
    if (some.length > 1) box.append(...some.map((file, at) => fileRow(file, at ? `Version ${at + 1}` : "Version 1, best for the phone")));
    else if (some.length) box.append(make("p", { class: "facts" }, facts(some[0])));
    box.append(watching(title.p[0], changed));
    return box;
  }
  const seasons = new Set([...some.map((file) => file[SEASON]), ...title.p.map((part) => part.s)]);
  for (const season of [...seasons].sort((a, b) => (a || 9999) - (b || 9999))) {
    const mine = some.filter((file) => file[SEASON] === season), part = title.p.find((one) => one.s === season), chosen = best(mine);
    const name = part ? seasonName(part) : season ? `Season ${season}` : season === 0 ? "Specials" : "Season not known";
    const state = make("span", { class: "said" }), show = () => { const { state: said, settled } = part ? now(part) : {}; state.textContent = settled ? STATES[said] ?? "" : ""; };
    const whole = make("details", {}, make("summary", {}, make("b", {}, name), make("span", { class: "facts" }, mine.length ? `${many(chosen.length, "episode")} · ${bytes(chosen.reduce((sum, file) => sum + file[SIZE], 0))}` : "Not on a drive"), state));
    whole.addEventListener("toggle", () => {
      if (!whole.open || whole.children.length > 1) return;
      whole.append(make("div", { class: "inside" }, part ? watching(part, () => { show(); changed(); }) : "", ...mine.map((file) => fileRow(file, [number(file), file[NAME]].filter(Boolean).join(" ") || "Video"))));
    });
    show();
    box.append(make("div", { class: "season" }, mine.length ? tick(`Put ${name} on the iPhone`, () => { const found = best(mine).map((file) => file[0]); return [...new Set([...found, ...mine.map((file) => file[0]).filter(marked)])]; }) : make("span"), whole));
  }
  return box;
}
function watching(part, changed) { // the same buttons as under Watched on the laptop
  const box = make("div", { class: "watching" });
  const draw = () => {
    const { state, verdict, settled } = now(part), press = (...values) => { answer([part], ...values); draw(); changed(); };
    box.replaceChildren(make("div", { class: "choices" }, ...["yes", "no", "unsure", ...(part.of.r ? ["some"] : [])].map((one) => button(STATES[one], () => press(one, verdict), { "aria-pressed": String(settled && state === one) }))),
      judged(part) ? make("div", { class: "choices" }, ...[...Object.keys(rounds), "forgotten"].map((side) => button(verdictName(side), () => press(state, sideOf(verdict) === side ? "" : side), { "aria-pressed": String(sideOf(verdict) === side) }))) : "",
      judged(part) && rounds[sideOf(verdict)] ? make("div", { class: "choices" }, ...rounds[sideOf(verdict)].map((one) => { const on = verdict === one || (one === "9" && ["nine", "10"].includes(verdict)); return button(verdictName(one), () => press(state, on ? sideOf(one) : one), { "aria-pressed": String(on) }); })) : "",
      part.e ? make("p", { class: "facts" }, part.e) : "");
  };
  draw();
  return box;
}
function chosenList(test, empty) { // Marked and On iPhone: the videos themselves
  const want = asked(), fitting = titles.filter((title) => title.f && fits(title, want)), some = [];
  choices(want, titles.filter((title) => files[title.i]?.some((file) => test(file[0]))));
  for (const title of fitting) for (const file of files[title.i] ?? []) if (test(file[0])) some.push([title, file]);
  $("#count").textContent = some.length ? `${many(some.length, "video")}, ${bytes(some.reduce((sum, [, file]) => sum + file[SIZE], 0))}` : "";
  $("#list").replaceChildren(...some.slice(0, limit * 5).map(([title, file]) => make("li", {}, view === "marked" ? tick(about(title), () => [file[0]]) : make("span"),
    make("div", { class: "one" }, make("span", { class: "cover" }, picture(title, "w92")), make("span", {}, make("span", { class: "title" }, about(title)), make("span", {}, [number(file), file[NAME]].filter(Boolean).join(" ")), make("span", { class: "facts" }, facts(file)))))));
  $("#more").hidden = some.length <= limit * 5;
  $("#none").textContent = some.length ? "" : empty;
}
function asked() { const want = wanted(); want.words = plain(want.q).split(/\s+/).filter(Boolean); return want; }

function draw() {
  if (!ready) return;
  const want = asked(), on = FILTERS.filter((field) => has(want, field)).length;
  $("#toggle").textContent = on ? `Filters and sorting (${on} on)` : "Filters and sorting";
  for (const one of document.querySelectorAll("nav button")) one.setAttribute("aria-pressed", one.dataset.view === view);
  $("#review").hidden = view !== "review"; $("#listed").hidden = view === "review";
  document.body.classList.toggle("reviewing", view === "review");
  total();
  if (view === "review") return review(false);
  const open = new Set([...document.querySelectorAll("#list > li > details[open]")].map((one) => one.parentElement.dataset.i));
  if (view === "marked") return chosenList(marked, "Nothing is marked. Tick films or episodes in the library, and the laptop copies them when the iPhone is on the cable.");
  if (view === "phone") return chosenList(there, "Nothing here yet. Videos come here once the laptop has copied them to the iPhone.");
  const pool = titles.filter((title) => title.f);
  choices(want, pool);
  const found = pool.filter((title) => fits(title, want)).sort((a, b) => SORT[want.sort](a, b) || a.at - b.at);
  $("#count").textContent = found.length ? `${many(found.length, "title")}, ${bytes(found.reduce((sum, title) => sum + title.m, 0))}` : "";
  $("#list").replaceChildren(...found.slice(0, limit).map((title) => { const item = row(title); item.dataset.i = title.i; if (open.has(title.i)) item.lastChild.open = true; return item; }));
  $("#more").hidden = found.length <= limit;
  $("#none").textContent = found.length ? "" : "Nothing found. Try fewer words or filters.";
}

// Review: one film or season at a time, with the rounds of the laptop
const SHOW = {
  seen: [["open", "Not answered", (part) => !now(part).settled], ["unsure", "Unsure", (part) => now(part).state === "unsure"], ["some", "Some episodes", (part) => now(part).state === "some"]],
  verdict: [["open", "No verdict yet", (part) => confirmed(part) && !now(part).verdict], ["forgotten", "Don't remember", (part) => now(part).verdict === "forgotten"], ["all", "Everything watched", confirmed]],
  finer: [["negative", "Negative", (part) => judged(part) && now(part).verdict === "negative"], ["neutral", "Neutral", (part) => judged(part) && now(part).verdict === "neutral"],
    ["positive", "Positive", (part) => judged(part) && now(part).verdict === "positive"], ["spanned", "Not sure where", (part) => judged(part) && Object.values(rounds).some((round) => round[3] === now(part).verdict)]],
  ten: [["open", "Rated 9", (part) => judged(part) && now(part).verdict === "9"], ["all", "Every 9 and 10", (part) => judged(part) && ["9", "nine", "10"].includes(now(part).verdict)]],
};
let queue = [], at = 0, last = null;
const loose = (part) => part.s == null && part.of.p.length > 1 && !now(part).mine; // episodes of which the season is not known
const step = () => $("#question").value;
function review(again = true) { // `again`: another question or filter; else what is on the screen stays
  const want = asked(), pool = titles.filter((title) => fits(title, want)), parts = pool.flatMap((title) => title.p).filter((part) => !loose(part));
  choices(want, titles);
  const which = $("#which").value, rows = SHOW[step()];
  $("#which").replaceChildren(...rows.map(([value, words, test]) => make("option", { value }, `${words} (${count(parts.filter(test).length)})`)));
  $("#which").value = rows.some(([value]) => value === which) ? which : rows[0][0];
  const whole = step() === "seen" ? parts : step() === "verdict" ? parts.filter(confirmed) : step() === "finer" ? parts.filter((part) => judged(part) && sideOf(now(part).verdict) in rounds) : parts.filter(SHOW.ten[1][2]);
  $("#done").max = whole.length || 1;
  $("#done").value = whole.filter((part) => { const { verdict, settled } = now(part); return { seen: settled, verdict, finer: !(verdict in rounds), ten: verdict !== "9" }[step()]; }).length;
  if (!again && queue.length) return card();
  const test = rows.find(([value]) => value === $("#which").value)[2];
  // a series of which nothing is known is asked about once, and only when you have seen it about each season
  const once = (title) => step() === "seen" && title.r && !title.e && title.p.length > 1 && title.p.every((part) => test(part) && !now(part).mine && !part.e);
  const known = (part) => Boolean(part.of.e || part.e);
  queue = pool.flatMap((title) => (once(title) ? [title.all] : title.p.filter((part) => test(part) && !loose(part))))
    .sort((a, b) => known(b) - known(a) || SORT[want.sort](a.of, b.of) || a.of.at - b.of.at || (a.s || 999) - (b.s || 999));
  at = 0; last = null;
  card();
}
function card() {
  const part = queue[at], title = part?.of, whole = part && part === title.all;
  $("#card").hidden = !part; $("#skip").disabled = !part; $("#back").disabled = !at;
  $("#empty").textContent = part ? "" : queue.length ? "That was the last one." : "Nothing to review here.";
  $("#said").hidden = !last; $("#said span").textContent = last?.text ?? "";
  $("#keys").replaceChildren(...(part ? options(part) : []));
  if (!part) return;
  $("#place").textContent = `${count(at + 1)} of ${count(queue.length)}`;
  $("#name").textContent = about(title);
  $("#season").textContent = whole ? `Series, ${many(title.p.length, "season")}` : seasonName(part) || "Film";
  $("#about").textContent = [part.e || title.e, title.g?.join(", "), title.l?.slice(0, 4).join(", "), title.d?.join(", ") ?? "Not on a drive"].filter(Boolean).join(" · ");
  $("#poster").replaceChildren(picture(title, "w342"));
  $("#text").textContent = texts[title.i] ?? "";
  for (const next of queue.slice(at + 1, at + 4)) if (next.of.c) new Image().src = `${ON_TMDB}w342${next.of.c}`; // so that you need not wait
}
function options(part) {
  const { state, verdict, settled } = now(part), title = part.of;
  const one = (words, on, action) => button(words, action, { "aria-pressed": String(Boolean(on)) }), judge = (words, value) => one(words, verdict === value, () => decide([part], judged(part) ? state : "yes", value));
  if (step() === "verdict") return [...Object.keys(rounds), "forgotten"].map((side) => one(verdictName(side), sideOf(verdict) === side, () => decide([part], judged(part) ? state : "yes", sideOf(verdict) === side ? verdict : side)))
    .concat(one("Not watched", state === "no", () => decide([part], "no", "")), one("Unsure if I watched it", state === "unsure", () => decide([part], "unsure", "")));
  if (step() === "finer") return [...(rounds[sideOf(verdict)] ?? []).map((value) => judge(verdictName(value), value)), one("Wrong category", false, () => decide([part], state, ""))];
  if (step() === "ten") return [judge(verdictName("10"), "10"), judge("No, it stays a 9", "nine")];
  if (part === title.all) return [one("Watched, all or some", false, () => { queue = queue.toSpliced(at, 1, ...title.p); card(); }), one("Not watched", state === "no", () => decide([part], "no", "")), one("Unsure", state === "unsure", () => decide([part], "unsure", ""))];
  const others = title.r ? title.p.filter((other) => other === part || (other.s != null && !now(other).settled)) : [];
  return [...["yes", "no", "unsure", ...(title.r ? ["some"] : [])].map((value) => one(STATES[value], settled && state === value, () => decide([part], value, verdict))),
    ...(others.length > 1 ? [one(`Watched all ${others.length} seasons left`, false, () => decide(others, "yes", ""))] : [])];
}
function decide(parts, state, verdict) {
  last = { values: Object.fromEntries(parts.map((part) => [part.i, before(part)])), at, queue, text: `${about(parts[0].of)}: ${verdict ? verdictName(verdict) : STATES[state]}` };
  answer(parts, state, verdict);
  const done = new Set(parts);
  do at += 1; while (at < queue.length && done.has(queue[at]));
  review(false);
}
$("#undo").addEventListener("click", () => {
  if (!last) return;
  reviews.change(last.values, "v");
  ({ queue, at } = last); last = null;
  review(false);
});
$("#back").addEventListener("click", () => { at = Math.max(0, at - 1); card(); });
$("#skip").addEventListener("click", () => { at = Math.min(queue.length, at + 1); card(); });
$("#question").addEventListener("change", () => { $("#which").value = ""; review(); });
$("#which").addEventListener("change", () => review());

// The lists stay on the phone, and are fetched again only when versions.json says that they changed
const store = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open("media-lists").catch(() => null));
async function list(name, version) {
  const kept = await store(), place = `/${name}-${version}`, had = await kept?.match(place);
  if (had) return had.json();
  const answer = await marks.read(name);
  if (!answer.ok) throw new Error(`${answer.status}`);
  const text = await answer.text(), found = JSON.parse(text);
  if (kept) try {
    for (const old of await kept.keys()) if (new URL(old.url).pathname.startsWith(`/${name}-`)) await kept.delete(old);
    await kept.put(place, new Response(text));
  } catch { /* the phone may be full */ }
  return found;
}
const WHY = { 401: "This key is not accepted. It may be mistyped, expired or removed.", 403: "This key does not open anything here.", 404: "This key does not open anything here." };
let versions = "";
async function open() { // "" or why not
  const answer = await marks.read("versions.json");
  let text = localStorage["media.versions"] ?? ""; // without a connection: the lists as they were last time
  if (answer.ok) text = await answer.text(); else if (WHY[answer.status] || !text) return WHY[answer.status] ?? "There is no connection. Check it and try again.";
  if (text === versions) return "";
  const which = JSON.parse(text);
  let found;
  try { found = await Promise.all(["media.json", "files.json", "texts.json"].map((name) => list(name, which[name]))); }
  catch { return ready ? "" : "The lists could not be fetched. Check the connection and try again."; }
  localStorage["media.versions"] = versions = text;
  ({ verdicts, rounds, titles } = found[0]); [, files, texts] = found;
  videos = new Map();
  titles.forEach((title, index) => {
    title.at = index; title.x = plain(about(title));
    for (const part of title.p) part.of = title;
    if (title.a) { title.all = title.a; title.all.of = title; }
    for (const file of files[title.i] ?? []) videos.set(file[0], { title, file });
  });
  queue = []; last = null; // of the old list
  ready = true;
  return "";
}
async function start() {
  $("#loading").hidden = false; $("#setup").hidden = true;
  const why = await open();
  $("#loading").hidden = true;
  if (why) { $("#bad").textContent = why; $("#setup").hidden = false; return false; }
  for (const place of ["#media", "#nav", "#foot", "#credit"]) $(place).hidden = false;
  draw(); marks.sync(); reviews.sync();
  return true;
}
async function look() { if (ready) { marks.sync(); reviews.sync(); const old = versions; await open(); if (versions !== old) draw(); } }
$("#setup").addEventListener("submit", async (event) => {
  event.preventDefault();
  key = $("#key").value.trim(); $("#bad").textContent = "";
  if (key && await start()) { localStorage["media.key"] = key; $("#key").value = ""; $("#forget").hidden = false; }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
addEventListener("online", look);
$("#forget").addEventListener("click", async () => {
  const forget = $("#forget");
  if (!forget.dataset.sure) { forget.dataset.sure = 1; forget.textContent = marks.waiting() || reviews.waiting() ? "Some marks are not saved yet. Tap again to remove the key anyway" : "Tap again to remove the key"; return; }
  for (const name of Object.keys(localStorage)) if (name.startsWith("media.")) localStorage.removeItem(name);
  if (typeof caches !== "undefined") await caches.delete("media-lists").catch(() => {});
  location.reload();
});

const keep = () => { try { localStorage["media.look"] = JSON.stringify({ ...wanted(), view }); } catch { /* full */ } };
const fresh = () => { limit = STEP; queue = []; document.querySelectorAll("#list details[open]").forEach((one) => (one.open = false)); draw(); keep(); };
$("nav").addEventListener("click", (event) => { const one = event.target.closest("button"); if (one) { view = one.dataset.view; fresh(); scrollTo(0, 0); } });
let typing;
form.elements.q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(fresh, 150); });
$("#row").addEventListener("change", fresh);
form.addEventListener("submit", (event) => { event.preventDefault(); form.elements.q.blur(); });
form.addEventListener("reset", () => setTimeout(() => { for (const field of MANY) fillMany($(`[data-name=${field}]`), [], []); for (const field of FILTERS) if (!MANY.includes(field)) form.elements[field].value = ""; fresh(); }));
$("#more").addEventListener("click", () => { limit += STEP; draw(); });
$("#toggle").addEventListener("click", () => $("#toggle").setAttribute("aria-expanded", $("#row").classList.toggle("open")));

{ // as it was left
  let look = {};
  try { look = JSON.parse(localStorage["media.look"] || "{}"); } catch { /* none */ }
  if (["all", "review", "marked", "phone"].includes(look.view)) view = look.view;
  form.elements.q.value = look.q ?? "";
  if (SORT[look.sort]) form.elements.sort.value = look.sort;
  for (const field of FILTERS) if (MANY.includes(field)) { const some = [look[field] ?? []].flat(); fillMany($(`[data-name=${field}]`), some.map((value) => [value, value]), some); }
    else if (look[field]) form.elements[field].replaceChildren(make("option", { value: look[field] }, look[field]));
  key = localStorage["media.key"] || localStorage["library.key"] || null;
  $("#forget").hidden = !localStorage["media.key"];
  if (key) start().then((opened) => { if (!opened && !localStorage["media.key"]) $("#bad").textContent = ""; }); else $("#setup").hidden = false;
}
