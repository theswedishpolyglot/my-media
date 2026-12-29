'use strict';
// The marks are kept as {books: {id: {m, mt, s, st}}}
// m: 1 marked, 0 not, changed at mt; s: the day it was copied to the phone, or 0, changed at st (times in ms).
// The answers are kept in the same way, with v (1 negative, 2 neutral, 3 positive, 0 not sure, null taken back), changed at vt.
// Whoever saves first reads the newest file and joins the two: for each book the latest change counts.
function join(one, two) {
  const books = { ...one };
  for (const [id, b] of Object.entries(two)) {
    const a = books[id] ?? {}, c = { ...a };
    for (const [value, when] of [['m', 'mt'], ['s', 'st'], ['v', 'vt']]) if ((b[when] ?? 0) > (a[when] ?? 0)) { c[value] = b[value]; c[when] = b[when]; }
    books[id] = c;
  }
  return books;
}
class Marks {
  constructor({ repo, key, changed, status, file = 'marks' }) {
    Object.assign(this, { repo, key, changed, status, file, busy: false, again: false });
    this.books = this.kept('books'); this.unsaved = this.kept('unsaved'); // changes stay here until they are saved
  }
  place(name) { return 'media.' + (name === 'books' ? this.file : name + (this.file === 'marks' ? '' : '.' + this.file)); }
  kept(name) { try { return JSON.parse(localStorage[this.place(name)] || '{}'); } catch { return {}; } }
  on(id) { return (this.unsaved[id]?.m ?? this.books[id]?.m) === 1; }
  sent(id) { return Boolean(this.books[id]?.s); }
  get(id) { const one = this.unsaved[id]; return one && 'v' in one ? one.v : this.books[id]?.v; }
  waiting() { return Object.keys(this.unsaved).length > 0; }
  store(name) { try { localStorage[this.place(name)] = JSON.stringify(this[name]); return true; } catch { return false; } }
  set(ids, on) { this.change(Object.fromEntries(ids.map((id) => [id, on ? 1 : 0])), 'm'); }
  change(values, name) { // {id: value} of m or v
    const when = name + 't';
    this.unsaved = join(this.kept('unsaved'), this.unsaved); // the page can be open twice on one device
    for (const [id, value] of Object.entries(values)) this.unsaved[id] = { [name]: value, [when]: Math.max(Date.now(), (this.books[id]?.[when] ?? 0) + 1, (this.unsaved[id]?.[when] ?? 0) + 1) };
    this.status(this.store('unsaved') ? 'Saving…' : 'Saving… keep this page open');
    clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), 1200); // several taps in one go
  }
  async call(path, type, options = {}) {
    try {
      return await fetch(`https://api.github.com/repos/${this.repo}/contents/${path}`, { cache: 'no-store', ...options,
        headers: { Accept: type, Authorization: `Bearer ${this.key()}`, 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch { return { ok: false, status: 0 }; }
  }
  read(path) { return this.call(path, 'application/vnd.github.raw+json'); }
  // {sha, books} of the newest file, or the answer's status when it cannot be read
  async newest() {
    const answer = await this.call(this.file + '.json', 'application/vnd.github+json');
    if (answer.status === 404) return { books: {} };
    if (!answer.ok) return { status: answer.status };
    const file = await answer.json();
    let text;
    if (file.content) text = new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
    else { const raw = await this.read(this.file + '.json'); if (!raw.ok) return { status: raw.status }; text = await raw.text(); } // above 1 MB
    return { sha: file.sha, books: JSON.parse(text).books };
  }
  async sync() {
    if (this.busy) { this.again = true; return; }
    this.busy = true; clearTimeout(this.timer);
    let done = false, elsewhere = false, why = 'Not saved yet, no connection';
    const refused = (status) => { if (status === 401 || status === 403) why = 'Not saved: the key is not accepted'; };
    try {
      this.unsaved = join(this.kept('unsaved'), this.unsaved);
      for (let turn = 0; turn < 6 && !done; turn++) {
        const { status, sha, books: there } = await this.newest();
        if (!there) { refused(status); break; }
        elsewhere ||= JSON.stringify(there) !== JSON.stringify(this.books); this.books = there;
        const mine = { ...this.unsaved };
        if (!Object.keys(mine).length) { done = true; break; }
        const books = join(there, mine);
        const text = '{"books":{\n' + Object.keys(books).sort().map((id) => JSON.stringify(id) + ':' + JSON.stringify(books[id])).join(',\n') + '\n}}\n';
        const put = await this.call(this.file + '.json', 'application/vnd.github+json', { method: 'PUT', body: JSON.stringify({
          message: this.file === 'marks' ? 'Marks' : 'Answers', content: btoa(text), ...(sha ? { sha } : {}) }) });
        if (put.ok) {
          this.books = books; done = true; this.unsaved = join(this.kept('unsaved'), this.unsaved);
          for (const [id, change] of Object.entries(mine)) if (JSON.stringify(this.unsaved[id]) === JSON.stringify(change)) delete this.unsaved[id];
        } else if (put.status === 409 || put.status === 422) await new Promise((r) => setTimeout(r, 200 + Math.random() * 600)); // someone else saved just now
        else { refused(put.status); break; }
      }
    } catch { done = false; why = 'Not saved yet, the marks could not be read'; }
    this.busy = false; this.store('books'); this.store('unsaved'); this.changed(elsewhere);
    if (!done && !this.waiting()) why = 'Offline: marks as last seen';
    this.status(done && !this.waiting() ? 'Saved' : done ? 'Saving…' : why);
    if (this.again || (done && this.waiting())) { this.again = false; this.sync(); }
    else if (!done && this.waiting()) this.timer = setTimeout(() => this.sync(), 20000);
  }
}
