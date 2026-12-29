"use strict";
// A filter where several values can be ticked: <details class="many" data-name="l"><summary></summary><div></div></details>
// The ticks are ordinary checkboxes of the form, so FormData.getAll(name) gives what is chosen.
function fillMany(box, options, chosen, any = "Any") { // options: [[value, text], ...]
  const name = box.dataset.name, list = box.lastElementChild, focused = list.contains(document.activeElement) ? document.activeElement.value : null;
  const place = list.scrollTop, texts = [];
  list.replaceChildren(...options.map(([value, text]) => {
    const label = document.createElement("label"), tick = document.createElement("input");
    Object.assign(tick, { type: "checkbox", name, value, checked: chosen.includes(value) });
    if (tick.checked) texts.push(text.replace(/ \([\d.,\s]+\)$/, ""));
    label.append(tick, text);
    return label;
  }));
  list.scrollTop = place;
  if (focused !== null) [...list.querySelectorAll("input")].find((tick) => tick.value === focused)?.focus({ preventScroll: true });
  box.firstElementChild.textContent = texts.length > 2 ? `${texts.length} chosen` : texts.join(", ") || any;
  box.firstElementChild.title = texts.join(", ");
  box.classList.toggle("on", texts.length > 0);
}
// one list open at a time; a click elsewhere or Escape closes it
document.addEventListener("click", (event) => {
  for (const box of document.querySelectorAll("details.many[open]")) if (!box.contains(event.target)) box.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") for (const box of document.querySelectorAll("details.many[open]")) { box.open = false; box.firstElementChild.focus(); }
});
