"use strict";
{
  const $ = (selector) => document.querySelector(selector);
  const OWNER = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "someone", REPO = `${OWNER}/media-marks`, VERSIONS = "now.json";
  let key = null, now = null; // now: {at, files: {name: version}, taken}

  async function call(path, type, options = {}) {
    try {
      return await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, { cache: "no-store", ...options,
        headers: { Accept: type, Authorization: `Bearer ${key}`, "X-GitHub-Api-Version": "2022-11-28" } });
    } catch { return { ok: false, status: 0 }; }
  }
  const raw = (path) => call(path, "application/vnd.github.raw+json");

  // Kept on this device, so that it opens at once and without a connection
  const memory = new Map();
  const kept = new Promise((done) => {
    try {
      const asked = indexedDB.open("my-media", 1);
      asked.onupgradeneeded = () => asked.result.createObjectStore("files");
      asked.onsuccess = () => done(asked.result);
      asked.onerror = asked.onblocked = () => done(null);
    } catch { done(null); }
  });
  async function store(mode, act) {
    const base = await kept;
    if (!base) return undefined;
    return new Promise((done) => {
      try {
        const work = base.transaction("files", mode), asked = act(work.objectStore("files"));
        work.oncomplete = () => done(asked?.result);
        work.onerror = work.onabort = () => done(undefined);
      } catch { done(undefined); }
    });
  }
  const get = async (name) => memory.get(name) ?? await store("readonly", (files) => files.get(name));
  const put = async (name, value) => { memory.set(name, value); if (await store("readwrite", (files) => files.put(value, name)) !== undefined) memory.delete(name); };

  const place = (name, version) => `${name} ${version}`;
  const coming = new Map();
  function fetched(name, version) { // each file once, also when it is asked for twice
    const at = place(name, version);
    if (!coming.has(at)) coming.set(at, (async () => {
      const had = await get(at);
      if (had) return had;
      for (let turn = 0; ; turn += 1) {
        const answer = await raw(`${name}.gz`);
        if (answer.ok) { const found = await answer.arrayBuffer(); await put(at, found); return found; }
        if (turn === 3 || [401, 403, 404].includes(answer.status)) throw new Error(`${answer.status}`);
        await new Promise((ready) => setTimeout(ready, 1000 * 2 ** turn));
      }
    })().catch((error) => { coming.delete(at); throw error; }));
    return coming.get(at);
  }
  async function read(name) {
    const packed = await fetched(name, now.files[name]);
    coming.delete(place(name, now.files[name])); // it is on this device now, and takes room in memory
    return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }
  async function all(which) { for (const [name, version] of Object.entries(which.files)) { await fetched(name, version); coming.delete(place(name, version)); } }
  async function tidy() {
    const used = new Set([VERSIONS, ...Object.entries(now.files).map(([name, version]) => place(name, version))]);
    for (const name of (await store("readonly", (files) => files.getAllKeys())) ?? []) if (!used.has(name)) await store("readwrite", (files) => files.delete(name));
  }

  // "" when there is nothing new, "new" when it is here completely, or what is wrong
  async function look() {
    const answer = await raw(VERSIONS);
    if (!answer.ok) return { 401: "The key is not accepted.", 403: "The key is not accepted.", 404: "This key does not open it." }[answer.status] ?? "No connection.";
    const next = await answer.json();
    if (now && JSON.stringify(next.files) === JSON.stringify(now.files)) { now.taken = next.taken; await put(VERSIONS, now); return ""; }
    if (now) try { await all(next); } catch { return "No connection."; }
    await put(VERSIONS, next);
    if (now) return "new";
    now = next;
    return "";
  }
  async function forget() {
    for (const name of Object.keys(localStorage)) if (name.startsWith("media.")) localStorage.removeItem(name);
    (await kept)?.close();
    await new Promise((done) => { const asked = indexedDB.deleteDatabase("my-media"); asked.onsuccess = asked.onerror = asked.onblocked = done; });
    location.reload();
  }

  async function open() { // what is wrong, or ""
    $("#loading").hidden = false; $("#setup").hidden = true;
    now = (await get(VERSIONS)) ?? null;
    let wrong = now ? "" : await look(), page = null;
    if (!wrong) try { page = await read("page"); } catch { wrong = "No connection."; now = null; }
    if (wrong) { $("#loading").hidden = true; $("#setup").hidden = false; $("#bad").textContent = wrong; return wrong; }
    globalThis.media = { call, raw, read, look, forget, get now() { return now; }, everything: () => all(now), forgettable: () => Boolean(localStorage["media.key"]) };
    const address = (text, type) => URL.createObjectURL(new Blob([text], { type }));
    const style = Object.assign(document.createElement("link"), { rel: "stylesheet", href: address(page.css, "text/css") });
    await new Promise((done) => { style.onload = style.onerror = done; document.head.append(style); });
    document.querySelector('link[href^="style.css"]').remove();
    document.body.innerHTML = page.html;
    for (const [, text] of page.js) await new Promise((done, failed) => {
      const script = Object.assign(document.createElement("script"), { src: address(text, "text/javascript"), onload: done, onerror: failed });
      document.head.append(script);
    });
    dispatchEvent(new Event("DOMContentLoaded")); // the scripts wait for it
    tidy();
    return "";
  }

  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    const typed = $("#key").value.trim();
    if (!typed) return;
    key = typed;
    if (!(await open())) localStorage["media.key"] = typed;
  });
  key = localStorage["media.key"] || localStorage["library.key"] || null;
  if (key) open().then((wrong) => { if (wrong && !localStorage["media.key"]) $("#bad").textContent = ""; });
  else $("#setup").hidden = false;
  if (typeof caches !== "undefined") caches.delete("media-lists").catch(() => {}); // of an earlier version
}
