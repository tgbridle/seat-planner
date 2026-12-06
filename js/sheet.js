"use strict";
// Phones: the guest list is a panel that slides up over the floor plan,
// like the one in a maps app. It has three resting heights:
//   peek  just the summary bar ("36 guests · 4 unseated · 3 conflicts")
//   half  half the screen: the list and the tables at the same time
//   full  nearly the whole screen
// Drag the bar (or the grip) to move it; tap the bar to open or close it.
// When a table is selected, the panel slides away so the table's options
// can show at the bottom instead.
// On wider screens the guest list is a normal side panel and this does nothing.

const sheet = (() => {
  const PEEK = 64;              // px: the summary bar
  const HALF = 0.55;            // of the available height
  const head = document.getElementById("sheetHead");
  let state = "peek";

  const active = () => isCompact() && matchMedia("(max-width: 860px)").matches;
  const room = () => panelEl.parentElement.clientHeight;
  const heightOf = s => (s === "peek" ? PEEK : s === "half" ? Math.round(room() * HALF) : room() - 8);

  function set(next) {
    if (!active()) {
      panelEl.style.height = "";
      delete document.body.dataset.sheet;
      return;
    }
    state = next;
    panelEl.style.height = heightOf(state) + "px";
    document.body.dataset.sheet = state;
    head.setAttribute("aria-expanded", String(state !== "peek"));
    if (state === "peek") panelEl.scrollTop = 0;
  }

  // ----- Dragging the bar -----
  head.addEventListener("pointerdown", e => {
    if (!active()) return;
    const startY = e.clientY, startH = panelEl.offsetHeight, startT = performance.now();
    let moved = false;
    head.setPointerCapture(e.pointerId);
    panelEl.classList.add("dragging-sheet"); // no animation while following the finger

    const onMove = ev => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      panelEl.style.height = clamp(startH - dy, PEEK, heightOf("full")) + "px";
    };
    const onUp = ev => {
      head.removeEventListener("pointermove", onMove);
      head.removeEventListener("pointerup", onUp);
      head.removeEventListener("pointercancel", onUp);
      panelEl.classList.remove("dragging-sheet");
      if (!moved) { set(state === "peek" ? "half" : "peek"); return; } // a tap
      // Snap to the nearest height, nudged by a quick flick.
      const h = panelEl.offsetHeight;
      const speed = (startY - ev.clientY) / Math.max(1, performance.now() - startT); // px/ms, up is positive
      const target = h + speed * 250;
      const nearest = ["peek", "half", "full"].reduce((a, b) => (Math.abs(heightOf(b) - target) < Math.abs(heightOf(a) - target) ? b : a));
      set(nearest);
    };
    head.addEventListener("pointermove", onMove);
    head.addEventListener("pointerup", onUp);
    head.addEventListener("pointercancel", onUp);
  });

  head.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set(state === "peek" ? "half" : "peek"); }
  });

  window.addEventListener("resize", () => set(state));
  compactQuery.addEventListener("change", () => set("peek"));

  return {
    set,
    get open() { return active() && state !== "peek"; },
    get active() { return active(); },
  };
})();

// "36 guests · 4 unseated · 3 conflicts" on the bar.
function renderSheetSummary(total, unseated, conflicts) {
  const summary = document.getElementById("sheetSummary");
  summary.replaceChildren(el("strong", null, plural(total, "guest")));
  if (unseated) summary.append(el("span", "sum-unseated", `${unseated} unseated`));
  if (conflicts) {
    const c = el("span", "sum-conflicts");
    c.innerHTML = ICONS.alert;
    c.append(plural(conflicts, "conflict"));
    summary.append(c);
  }
  if (!unseated && !conflicts && total) summary.append(el("span", "sum-ok", "everyone seated"));
}
