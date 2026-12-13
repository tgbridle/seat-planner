"use strict";
// Things you do with the mouse or finger on the plan: renaming in place,
// moving tables, dragging guests between tables, and the guest card.

// ================= Editing text in place =================
// Click a name, type, then Enter (or click away) to save; Escape cancels.

function startEdit(node, getCurrent, onSave) {
  if (store.readOnly || node.isContentEditable) return;
  const original = getCurrent();
  let cancelled = false;
  node.contentEditable = "true";
  node.focus();
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);

  // stopPropagation: the key finishes the edit and does nothing else
  // (Escape mustn't also deselect the table).
  const onKey = e => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); node.blur(); }
    if (e.key === "Escape") { e.stopPropagation(); cancelled = true; node.blur(); }
  };
  const onBlur = () => {
    node.removeEventListener("keydown", onKey);
    node.removeEventListener("blur", onBlur);
    node.contentEditable = "false";
    const value = cleanText(node.textContent);
    node.textContent = original;
    if (!cancelled && value && value !== original) onSave(value);
  };
  node.addEventListener("keydown", onKey);
  node.addEventListener("blur", onBlur);
}

function editTableName(node, tableId) {
  startEdit(node, () => findTable(store.plan, tableId).name, name => renameTable(tableId, name));
}

// ================= Moving tables =================
// Press on a table top and drag. A press without movement is just a click.

let suppressClick = false;

function tableDrag(surface, wrap, table, g) {
  surface.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.target.closest("button, [contenteditable='true']")) return;
    const startX = e.clientX, startY = e.clientY;
    const left0 = parseFloat(wrap.style.left), top0 = parseFloat(wrap.style.top);
    let moved = false;

    // Listen on the window rather than capturing the pointer: capturing
    // would send the click to the table top instead of the name inside it.
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      wrap.classList.remove("moving");
    };
    const onMove = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (viewport.isPinching()) { // a second finger landed: zoom instead
        stop();
        Object.assign(wrap.style, { left: left0 + "px", top: top0 + "px" });
        return;
      }
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      if (!moved) { moved = true; wrap.classList.add("moving"); closeCard(); }
      const z = viewport.zoom;
      wrap.style.left = left0 + (ev.clientX - startX) / z + "px";
      wrap.style.top = top0 + (ev.clientY - startY) / z + "px";
      // Red outline while it's too close to another table.
      const { x, y } = dropSpot();
      wrap.classList.toggle("blocked", collides(store.plan, table, x, y));
    };
    const dropSpot = () => ({ x: snap(parseFloat(wrap.style.left) + g.cx), y: snap(parseFloat(wrap.style.top) + g.cy) });
    const onUp = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      wrap.classList.remove("blocked");
      if (!moved) return;
      suppressClick = true; // the click that ends a drag shouldn't also rename the table
      setTimeout(() => { suppressClick = false; });
      let { x, y } = dropSpot();
      // Dropped too close to another table: settle in the nearest free spot.
      if (collides(store.plan, table, x, y)) ({ x, y } = findFreeSpot(store.plan, table, { x, y }));
      if (x === table.x && y === table.y) render(); // back where it was: tidy up
      else moveTable(table.id, x, y);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });
}

document.addEventListener("click", e => {
  if (suppressClick) { suppressClick = false; e.stopPropagation(); e.preventDefault(); }
}, true);

// ================= Moving guests (drag and drop) =================
// Drop a guest on:
//   an empty seat           -> they sit there
//   the spot at a rectangle's end -> they sit at that end
//   a table, or anyone at it -> they join that table
//   a row in the list        -> they go just above/below that person
//   "Guest list (unseated)"               -> they're unseated

let draggingId = null;

// The browser's drag and drop is for mice; on touch screens it gets in the
// way of our own finger dragging (below), so it's only switched on for mice.
const mousePointer = matchMedia("(pointer: fine)");

function draggable(node, guestId) {
  node.draggable = mousePointer.matches;
  touchDrag(node, { guestId });
  node.addEventListener("dragstart", e => {
    e.stopPropagation();
    draggingId = guestId;
    closeCard();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", guestId);
    requestAnimationFrame(() => { // after the browser snapshots the drag image
      node.classList.add("dragging");
      document.body.classList.add("dragging-guest");
    });
  });
  node.addEventListener("dragend", () => {
    draggingId = null;
    floorDrop = null;
    node.classList.remove("dragging");
    document.body.classList.remove("dragging-guest");
    clearDropHighlights();
  });
}

// An empty chair on a rectangle can be dragged to an end of its own table,
// and from an end back onto the table to return it to the sides.
let draggingChair = null;

function chairDraggable(node, tableId, index) {
  node.draggable = mousePointer.matches;
  touchDrag(node, { chair: { tableId, index } });
  node.addEventListener("dragstart", e => {
    e.stopPropagation();
    draggingChair = { tableId, index };
    closeCard();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", "");
    requestAnimationFrame(() => { node.classList.add("dragging"); startChairDrag(node); });
  });
  node.addEventListener("dragend", () => {
    draggingChair = null;
    floorDrop = null;
    node.classList.remove("dragging");
    endChairDrag();
    clearDropHighlights();
  });
}

function startChairDrag(node) {
  document.body.classList.add("dragging-chair");
  node.closest(".table-wrap").classList.add("chair-source");
}

function endChairDrag() {
  document.body.classList.remove("dragging-chair");
  document.querySelectorAll(".chair-source").forEach(n => n.classList.remove("chair-source"));
}

// What's being dragged with the mouse: a guest, or an empty chair.
function mouseItem() {
  return draggingChair ? { chair: draggingChair } : draggingId ? { guestId: draggingId } : null;
}

// The table and seat a dragged item comes from, or null (an unseated guest).
function seatOf(item) {
  if (item.chair) {
    const table = findTable(store.plan, item.chair.tableId);
    return table ? { table, index: item.chair.index } : null;
  }
  const found = locateGuest(store.plan, item.guestId);
  return found && found.table ? { table: found.table, index: found.index } : null;
}

// Moving round your own rectangle goes by exactly where on it you drop,
// which the floor works out (see "Dropping on the floor" below).
function roundOwnRect(node, tableId) {
  const item = mouseItem();
  const from = item && seatOf(item);
  return !!from && from.table.id === tableId && from.table.shape === "rect" && !!node.closest(".floor");
}

function acceptDrop(e) {
  if (!draggingId) return false;
  e.preventDefault();
  e.stopPropagation(); // the innermost target (a seat or row) wins over its table
  e.dataTransfer.dropEffect = "move";
  return true;
}

function takeDrop(e) {
  if (!acceptDrop(e)) return null;
  const id = draggingId;
  draggingId = null;
  clearDropHighlights();
  return id;
}

function dropTarget(node, target) {
  node.addEventListener("dragover", e => {
    if (roundOwnRect(node, target.tableId) || !acceptDrop(e)) return;
    if (node.classList.contains("drop-over")) return;
    clearDropHighlights();
    node.classList.add("drop-over");
  });
  node.addEventListener("dragleave", e => {
    if (!node.contains(e.relatedTarget)) node.classList.remove("drop-over");
  });
  node.addEventListener("drop", e => {
    if (roundOwnRect(node, target.tableId)) return;
    const id = takeDrop(e);
    if (id) moveGuest(id, target);
  });
}

// ----- Dropping on the floor -----
// A guest or empty chair dragged round its own rectangle with the mouse
// lands where it's dropped: on a seat, at an end, or in a gap along a side.
let floorDrop = null;
const floorEl = document.getElementById("floor");
floorEl.addEventListener("dragover", e => {
  const item = mouseItem();
  const from = item && seatOf(item);
  if (!from || from.table.shape !== "rect") return;
  floorDrop = findDrop(e.clientX, e.clientY, item);
  if (!floorDrop) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
});
floorEl.addEventListener("drop", e => {
  const act = floorDrop;
  floorDrop = null;
  if (!act) return;
  e.preventDefault();
  draggingId = null;
  draggingChair = null;
  clearDropHighlights();
  act();
});

// A row in the guest list: a line above or below it shows where the guest
// will go, depending on which half of the row the pointer is over.
function listDropTarget(row, tableId, guestId) {
  const below = e => {
    const r = row.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2;
  };
  row.addEventListener("dragover", e => {
    if (draggingId === guestId) return; // over itself: let the group handle it
    if (!acceptDrop(e)) return;
    const cls = below(e) ? "drop-after" : "drop-before";
    if (row.classList.contains(cls)) return;
    clearDropHighlights();
    row.classList.add(cls);
  });
  row.addEventListener("dragleave", e => {
    if (!row.contains(e.relatedTarget)) row.classList.remove("drop-before", "drop-after");
  });
  row.addEventListener("drop", e => {
    if (draggingId === guestId) return;
    const after = below(e);
    const id = takeDrop(e);
    if (id) moveGuest(id, { tableId, anchorId: guestId, after });
  });
}

// ================= Reordering tables in the list =================
// Drag a table's handle up or down the guest list. Only the list order
// changes; the table stays where it is on the floor.

let draggingTableId = null;

function tableListDrag(handle, group, tableId) {
  handle.draggable = mousePointer.matches;
  touchDrag(handle, { tableId });
  handle.addEventListener("dragstart", e => {
    e.stopPropagation();
    draggingTableId = tableId;
    closeCard();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", tableId);
    e.dataTransfer.setDragImage(group, 24, 16);
    requestAnimationFrame(() => group.classList.add("dragging"));
  });
  handle.addEventListener("dragend", () => {
    draggingTableId = null;
    group.classList.remove("dragging");
    clearDropHighlights();
  });

  const below = e => {
    const r = group.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2;
  };
  const isOtherTable = () => draggingTableId && draggingTableId !== tableId;
  group.addEventListener("dragover", e => {
    if (!isOtherTable()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const cls = below(e) ? "drop-after" : "drop-before";
    if (group.classList.contains(cls)) return;
    clearDropHighlights();
    group.classList.add(cls);
  });
  group.addEventListener("dragleave", e => {
    if (!group.contains(e.relatedTarget)) group.classList.remove("drop-before", "drop-after");
  });
  group.addEventListener("drop", e => {
    if (!isOtherTable()) return;
    e.preventDefault();
    const id = draggingTableId, after = below(e);
    draggingTableId = null;
    clearDropHighlights();
    reorderTable(id, tableId, after);
  });
}

// ================= Dragging with a finger =================
// Touch screens can't use the browser's drag and drop, so this does the
// same job with pointer events: drag a guest (on the floor, or by the ⋮⋮
// handle in the list) or a table's handle, and drop it anywhere you could
// with a mouse. A label follows your finger and the drop spot lights up.

function touchDrag(node, item) {
  node.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" || store.readOnly) return;
    const startX = e.clientX, startY = e.clientY;
    let ghost = null;
    let drop = null;
    let last = null;     // where the finger is
    let scroller = null; // keeps the list scrolling while the finger rests near an edge

    const scrollLoop = () => {
      if (!ghost) return;
      if (autoScrollList(last.y)) drop = findDrop(last.x, last.y, item); // the list moved under the finger
      scroller = requestAnimationFrame(scrollLoop);
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cancelAnimationFrame(scroller);
      if (ghost) ghost.remove();
      node.classList.remove("dragging");
      document.body.classList.remove("dragging-guest");
      if (item.chair) endChairDrag();
      clearDropHighlights();
    };
    const onMove = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (viewport.isPinching()) { stop(); return; } // a second finger: zoom instead
      if (!ghost) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return;
        ghost = el("div", "drag-ghost", dragLabel(item));
        document.body.append(ghost);
        node.classList.add("dragging");
        if (item.guestId) document.body.classList.add("dragging-guest");
        if (item.chair) startChairDrag(node);
        closeCard();
        closePicker();
        // Typing somewhere (e.g. renaming)? Finish, so the keyboard closes.
        const typing = document.activeElement;
        if (typing && typing.matches("input, textarea, [contenteditable]")) typing.blur();
        scroller = requestAnimationFrame(scrollLoop);
      }
      last = { x: ev.clientX, y: ev.clientY };
      ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY - 28}px)`;
      drop = findDrop(ev.clientX, ev.clientY, item);
    };
    const onUp = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const dropped = ghost && drop;
      const wasDragging = !!ghost;
      stop();
      if (!wasDragging) return; // a tap: let the click through
      suppressClick = true;
      setTimeout(() => { suppressClick = false; });
      if (dropped) dropped();
    };
    const onCancel = ev => { if (ev.pointerId === e.pointerId) stop(); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  });
}

function dragLabel(item) {
  if (item.chair) return "Empty seat";
  if (item.tableId) return findTable(store.plan, item.tableId).name;
  const found = locateGuest(store.plan, item.guestId);
  return found ? found.guest.name : "";
}

// What's under the finger, lit up, and what dropping there would do.
function findDrop(x, y, item) {
  clearDropHighlights();
  const under = document.elementFromPoint(x, y);
  if (!under) return null;
  const mark = (node, cls) => { node.classList.add(cls); };
  const half = node => { const r = node.getBoundingClientRect(); return y > r.top + r.height / 2; };
  const groupTable = group => (group.classList.contains("unseated") ? null : group.dataset.table);

  if (item.tableId) { // reordering tables in the list
    const unseated = under.closest(".group.unseated");
    if (unseated) { // it's always first, so: move to the top
      const first = store.plan.tables[0];
      if (first.id === item.tableId) return null;
      mark(unseated, "drop-after");
      return () => reorderTable(item.tableId, first.id, false);
    }
    const group = under.closest(".group[data-table]");
    if (!group || group.dataset.table === item.tableId) return null;
    const after = half(group);
    mark(group, after ? "drop-after" : "drop-before");
    return () => reorderTable(item.tableId, group.dataset.table, after);
  }

  const onFloor = under.closest(".floor");
  const tableOf = node => node.closest(".table-wrap").dataset.table;

  const from = seatOf(item);
  const ownRect = onFloor && from && from.table.shape === "rect" ? from : null;
  if (item.chair) return ownRect ? ownTableDrop(item, ownRect, x, y, under) || null : null;

  const id = item.guestId;
  const row = under.closest(".row[data-guest]");
  if (row && row.dataset.guest !== id) {
    const after = half(row);
    mark(row, after ? "drop-after" : "drop-before");
    const tableId = groupTable(row.closest(".group"));
    return () => moveGuest(id, { tableId, anchorId: row.dataset.guest, after });
  }
  if (ownRect) {
    const act = ownTableDrop(item, ownRect, x, y, under);
    if (act !== undefined) return act;
  }
  // On the floor, seats are small under a finger, so the nearest one
  // within a short reach counts.
  const spot = onFloor && nearestOnFloor(x, y, ".end-slot, .seat.open, .seat[data-guest], .label[data-guest]", n => n.dataset.guest === id);
  if (spot) {
    mark(spot, "drop-over");
    const tableId = tableOf(spot);
    if (spot.classList.contains("end-slot")) return () => moveGuest(id, { tableId, end: spot.dataset.end });
    if (spot.classList.contains("open")) return () => moveGuest(id, { tableId, seatIndex: Number(spot.dataset.index) });
    return () => moveGuest(id, { tableId, at: spot.dataset.guest });
  }
  const wrap = under.closest(".table-wrap");
  if (wrap) {
    mark(wrap.querySelector(".surface"), "drop-over");
    return () => moveGuest(id, { tableId: wrap.dataset.table });
  }
  const group = under.closest(".group");
  if (group) {
    mark(group, "drop-over");
    return () => moveGuest(id, { tableId: groupTable(group) });
  }
  return null;
}

// Dragging someone, or an empty chair, round their own rectangle. Returns
// what dropping at x, y would do; null to do nothing; or undefined when
// it's not on or by that table, so other tables can be tried.
function ownTableDrop(item, { table, index }, x, y, under) {
  const inTable = `.table-wrap[data-table="${table.id}"]`;
  const parts = `${inTable} .end-slot, ${inTable} .seat, ${inTable} .label[data-guest]`;
  const isSelf = node => item.chair
    ? node.classList.contains("open") && Number(node.dataset.index) === index
    : node.dataset.guest === item.guestId;
  // Right on a seat, a name or an end spot; else in a gap along a side;
  // else near a seat or end spot.
  let spot = under.closest(parts);
  if (spot && isSelf(spot)) return null;
  if (!spot) {
    const gap = sideGap(table, index, x, y);
    if (gap === null) return null; // where it already is
    if (gap) {
      showGapMark(gap);
      const dest = { row: gap.row, k: gap.k };
      return item.chair
        ? () => moveEmptyChair(table.id, index, dest)
        : () => moveGuest(item.guestId, { tableId: table.id, gap: dest });
    }
    spot = nearestOnFloor(x, y, parts, isSelf);
  }
  if (!spot) return item.chair ? null : undefined;
  spot.classList.add("drop-over");
  if (spot.classList.contains("end-slot")) {
    const end = spot.dataset.end;
    return item.chair
      ? () => moveEmptyChair(table.id, index, { end })
      : () => moveGuest(item.guestId, { tableId: table.id, end });
  }
  if (spot.classList.contains("open")) {
    const seat = Number(spot.dataset.index);
    return item.chair
      ? () => moveEmptyChair(table.id, index, { seat })
      : () => moveGuest(item.guestId, { tableId: table.id, seatIndex: seat });
  }
  const at = spot.dataset.guest;
  return item.chair
    ? () => moveEmptyChair(table.id, index, { seat: table.seats.findIndex(g => g && g.id === at) })
    : () => moveGuest(item.guestId, { tableId: table.id, at });
}

// Which gap along a rectangle's long sides x, y is in: { row, k, mark },
// where k counts the seats to its left and mark is where to draw it.
// null if that's where seat `index` already is; undefined if x, y isn't
// along the sides.
function sideGap(table, index, x, y) {
  const surface = floorEl.querySelector(`.table-wrap[data-table="${table.id}"] .surface`);
  if (!surface) return undefined;
  const g = geometry(table), r = surface.getBoundingClientRect();
  const scale = r.width / g.W;
  const lx = (x - r.left - r.width / 2) / scale, ly = (y - r.top - r.height / 2) / scale;
  if (Math.abs(lx) > g.W / 2 + 12 || Math.abs(ly) > g.H / 2 + GAP + 60) return undefined;
  const row = ly < 0 ? "top" : "bottom";
  const [start, end] = sideRange(table);
  const t = Math.ceil((end - start) / 2);
  const first = row === "top" ? start : start + t, count = row === "top" ? t : end - start - t;
  const seats = Array.from({ length: count }, (_, n) => first + n);
  const k = seats.filter(i => g.placed[i].x < lx).length;
  const m = seats.indexOf(index);
  if (m !== -1 && (k === m || k === m + 1)) return null;
  const p = gapPoint(g.placed, seats, k, row);
  return { row, k, wrap: surface.parentNode, mark: { left: g.cx + p.x, top: g.cy + (seats.length ? p.y : (row === "top" ? -1 : 1) * (g.H / 2 + GAP)) } };
}

// A short line in the gap where the seat will go.
function showGapMark(gap) {
  const line = el("div", "gap-mark");
  Object.assign(line.style, { left: gap.mark.left + "px", top: gap.mark.top + "px" });
  gap.wrap.append(line);
}

// The drop spot on the floor nearest the finger: one it's on, else the
// closest within reach (seats can be tiny when zoomed out). Leaves out
// any node `skip` says to (the one being dragged).
function nearestOnFloor(x, y, selector, skip) {
  const REACH = 22;
  let best = null, bestDist = REACH;
  for (const node of floorEl.querySelectorAll(selector)) {
    if (skip && skip(node)) continue;
    const r = node.getBoundingClientRect();
    if (!r.width) continue; // hidden
    const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
    // Being right on a big name label counts a little less than being near a seat
    const d = Math.hypot(dx, dy) + (dx || dy || !node.classList.contains("label") ? 0 : 4);
    if (d < bestDist || (d === bestDist && !best)) { best = node; bestDist = d; }
  }
  return best;
}

// Holding a dragged guest near the top or bottom of the guest list scrolls
// it, faster the closer to the edge. Returns true if it scrolled.
function autoScrollList(y) {
  const r = panelEl.getBoundingClientRect();
  if (!r.height) return false;
  const EDGE = 64;
  const speed = y < r.top + EDGE ? -(r.top + EDGE - y) : y > r.bottom - EDGE ? y - (r.bottom - EDGE) : 0;
  if (!speed) return false;
  const before = panelEl.scrollTop;
  panelEl.scrollTop += clamp(speed / 4, -16, 16);
  return panelEl.scrollTop !== before;
}

function clearDropHighlights() {
  document.querySelectorAll(".drop-over, .drop-before, .drop-after")
    .forEach(n => n.classList.remove("drop-over", "drop-before", "drop-after"));
  document.querySelectorAll(".gap-mark").forEach(n => n.remove());
}

// ================= Notes on hover =================
// Hovering over a guest with notes (their name or seat, on the floor or in
// the list) shows the notes in a small bubble. Mouse only: on touch screens
// the notes are in the guest card.

const noteTipEl = el("div", "note-tip");
noteTipEl.setAttribute("role", "tooltip");
noteTipEl.hidden = true;
document.body.append(noteTipEl);

function showNoteTip(node) {
  const found = locateGuest(store.plan, node.dataset.guest);
  if (!found || !found.guest.note || draggingId || ui.cardGuestId === found.guest.id) { hideNoteTip(); return; }
  noteTipEl.replaceChildren(el("strong", null, found.guest.name), el("span", null, found.guest.note));
  noteTipEl.hidden = false;
  const r = node.getBoundingClientRect();
  const w = noteTipEl.offsetWidth, h = noteTipEl.offsetHeight;
  const above = r.top - h - 8 > 8;
  noteTipEl.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + "px";
  noteTipEl.style.top = (above ? r.top - h - 8 : r.bottom + 8) + "px";
}

function hideNoteTip() { noteTipEl.hidden = true; }

document.addEventListener("pointerover", e => {
  if (e.pointerType !== "mouse") return;
  const node = e.target.closest(".label[data-guest], .seat[data-guest], .row[data-guest]");
  if (node) showNoteTip(node); else hideNoteTip();
});
document.addEventListener("pointerdown", hideNoteTip);
document.addEventListener("wheel", hideNoteTip, { passive: true });

// ================= Guest card =================
// Opens next to the person you clicked, on the table or in the list.

const cardEl = document.getElementById("card");

function openCard(guestId, source) {
  if (!guestId || store.readOnly) return;
  if (ui.cardGuestId && ui.cardGuestId !== guestId) saveCardEdits();
  ui.cardGuestId = guestId;
  ui.cardSource = source;
  closeTableMenus(); // one thing open at a time
  document.body.classList.add("card-open");
  drawCard();
  // Ready to type with a keyboard; on touch screens, don't pop up the
  // on-screen keyboard just for opening the card.
  const input = cardEl.querySelector("input");
  if (input && mousePointer.matches) { input.focus({ preventScroll: true }); input.select(); }
}

function drawCard() {
  const p = store.plan;
  const found = locateGuest(p, ui.cardGuestId);
  if (!found) { closeCard(false); return; }
  const guest = found.guest;

  const head = el("div", "card-head");
  head.append(el("span", "card-title", "Guest"), iconButton("icon-btn small", "×", "Close", () => closeCard()));

  const nameField = el("label", "field");
  const input = el("input", "card-name");
  input.value = guest.name;
  input.maxLength = 120;
  input.addEventListener("change", saveCardEdits);
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); closeCard(); }
    if (e.key === "Escape") closeCard(false);
  });
  nameField.append(el("span", null, "Name"), input);

  const tableField = el("label", "field");
  const select = el("select");
  const none = el("option", null, UNSEATED_LABEL);
  none.value = "";
  select.append(none);
  for (const t of p.tables) {
    const option = el("option", null, `${t.name} (${guestsOf(t).length}/${t.seats.length})`);
    option.value = t.id;
    select.append(option);
  }
  select.value = found.table ? found.table.id : "";
  select.addEventListener("change", () => moveGuest(ui.cardGuestId, { tableId: select.value || null }));
  tableField.append(el("span", null, "Table"), select);

  const noteField = el("label", "field");
  const note = el("textarea", "card-note");
  Object.assign(note, { rows: 2, maxLength: MAX_NOTE, placeholder: "e.g. vegetarian, seat at the end", value: guest.note || "" });
  note.addEventListener("change", saveCardEdits);
  note.addEventListener("keydown", e => { if (e.key === "Escape") closeCard(false); });
  noteField.append(el("span", null, "Notes"), note);

  const foot = el("div", "card-foot");
  foot.append(
    // Someone at a table goes back to the guest list, never deleted from here
    found.table
      ? textButton("btn", "Unseat", () => {
        const id = ui.cardGuestId;
        closeCard();
        moveGuest(id, { tableId: null });
        toast(`${guest.name} moved to the Guest list (unseated)`, { label: "Undo", run: () => store.undo() });
      })
      : textButton("btn danger-text", "Remove guest", () => { const id = ui.cardGuestId; closeCard(); unseatOrRemove(id); }),
    textButton("btn primary", "Done", () => closeCard()),
  );

  cardEl.replaceChildren(head, nameField, tableField, noteField, renderPreferences(p, guest), foot);
  cardEl.hidden = false;
  highlightGuest();
  positionCard();
}

// "Seating preferences": a line per kind, listing the people chosen.
// Broken ones are shown in red. + adds someone, × removes them.
function renderPreferences(p, guest) {
  const section = el("div", "prefs");
  section.append(el("span", "prefs-title", "Seating preferences"));
  const broken = new Set(findConflicts(p).map(c => c.rule.id));
  const mine = rulesFor(p, guest.id);

  for (const type of RULE_TYPES) {
    const line = el("div", "pref-line");
    line.append(el("span", "pref-label", RULE_INFO[type].label));
    const chips = el("div", "pref-chips");
    for (const rule of mine.filter(r => r.type === type)) {
      const other = locateGuest(p, otherGuestId(rule, guest.id)).guest;
      const chip = el("span", "chip pref-chip" + (broken.has(rule.id) ? " broken" : ""));
      chip.append(el("span", null, other.name), iconButton("chip-x", "×", "Remove this preference", () => removeRule(rule.id)));
      if (broken.has(rule.id)) chip.title = "Not met at the moment";
      chips.append(chip);
    }
    const add = iconButton("chip add-chip", ICONS.plus, "Add someone: " + RULE_INFO[type].label.toLowerCase(), () => {
      const taken = new Set([guest.id, ...mine.filter(r => r.type === type).map(r => otherGuestId(r, guest.id))]);
      openSearch(add, {
        title: `${guest.name}: ${RULE_INFO[type].label.toLowerCase()}…`,
        placeholder: "Search your guests",
        candidates: everyoneExcept(taken),
        heading: "Choose someone",
        onPick: other => addRule(type, guest.id, other.id),
      });
    });
    chips.append(add);
    line.append(chips);
    section.append(line);
  }
  return section;
}

// Saves the name and notes typed into the card.
function saveCardEdits() {
  const found = ui.cardGuestId && locateGuest(store.plan, ui.cardGuestId);
  if (!found) return;
  const input = cardEl.querySelector(".card-name");
  const note = cardEl.querySelector(".card-note");
  const id = ui.cardGuestId;
  if (input) {
    const value = cleanText(input.value);
    if (value && value !== found.guest.name) renameGuest(id, value);
    else input.value = found.guest.name;
  }
  if (note && cleanNote(note.value) !== (found.guest.note || "")) setNote(id, note.value);
}

function closeCard(keepTyping = true) {
  if (!ui.cardGuestId) return;
  if (keepTyping) saveCardEdits();
  ui.cardGuestId = null;
  document.body.classList.remove("card-open");
  cardEl.hidden = true;
  cardEl.replaceChildren();
  highlightGuest();
}

function highlightGuest() {
  document.querySelectorAll("[data-guest]").forEach(n => n.classList.toggle("selected", n.dataset.guest === ui.cardGuestId));
}

// Next to the guest on the floor or in the list, whichever is showing.
// Unseated guests are only in the list.
function positionCard() {
  if (!ui.cardGuestId) return;
  const visible = node => node && node.getClientRects().length > 0 ? node : null;
  const anchor = (ui.cardSource === "floor" && visible(document.querySelector(`.label[data-guest="${ui.cardGuestId}"]`)))
    || visible(document.querySelector(`.row[data-guest="${ui.cardGuestId}"]`))
    || visible(document.querySelector(`.label[data-guest="${ui.cardGuestId}"]`));
  if (!anchor) { closeCard(false); return; }
  placeNear(cardEl, anchor);
}

// Puts a floating panel below an element if there's room on screen,
// otherwise above it.
// Stays inside the part of the screen you can see, which shrinks when a
// phone's keyboard is up; if it can't fit either side, it covers the element.
function placeNear(panel, anchor) {
  const r = anchor.getBoundingClientRect();
  const { top: viewTop, height: viewH } = visibleArea();
  panel.style.maxHeight = viewH - 16 + "px";
  const w = panel.offsetWidth, h = panel.offsetHeight;
  const minTop = viewTop + 8, maxTop = viewTop + viewH - h - 8;
  let top = r.bottom + 8;
  if (top > maxTop) top = clamp(r.top - h - 8, minTop, maxTop); // above it, but always on screen
  const left = clamp(r.left + r.width / 2 - w / 2, 8, document.documentElement.clientWidth - w - 8);
  panel.style.left = left + window.scrollX + "px";
  panel.style.top = top + window.scrollY + "px";
}

// Phones: centred across the screen, resting on the keyboard (or the bottom
// of the screen before it opens). Its bottom edge stays put, so it grows
// upwards as results appear and the search box (at the bottom) never moves.
function dockAboveKeyboard(panel) {
  const { top, height } = visibleArea();
  const screenW = document.documentElement.clientWidth;
  const w = Math.min(screenW - 16, 440);
  Object.assign(panel.style, { width: w + "px", height: "", maxHeight: Math.min(height - 16, 420) + "px" });
  Object.assign(panel.style, {
    left: (screenW - w) / 2 + window.scrollX + "px",
    top: top + height - panel.offsetHeight - 8 + window.scrollY + "px",
  });
}

// The part of the window not hidden by a phone's on-screen keyboard.
function visibleArea() {
  const vv = window.visualViewport;
  return vv && vv.scale < 1.01 ? { top: vv.offsetTop, height: vv.height } : { top: 0, height: window.innerHeight };
}

// Pressing anywhere else closes the card (and keeps the name typed).
document.addEventListener("pointerdown", e => {
  if (ui.cardGuestId && !e.target.closest("#card, #picker, [data-guest]")) closeCard();
});
// The picker is defined in picker.js, which loads after this file: a resize
// while the page is still loading mustn't call it before it exists.
const positionFloating = () => {
  positionCard();
  if (typeof positionPicker === "function") positionPicker();
};
panelEl.addEventListener("scroll", positionFloating);
window.addEventListener("resize", positionFloating);
// The keyboard opening or closing changes how much of the screen shows.
// Where the keyboard covers the page rather than shrinking it (iPhones),
// fit the app into what's left, so the top bar stays on screen.
function fitApp() {
  const app = document.querySelector(".app");
  const { top, height } = visibleArea();
  const covered = height < window.innerHeight - 1;
  app.style.top = covered ? top + "px" : "";
  app.style.height = covered ? height + "px" : "";
}
if (window.visualViewport) {
  const onView = () => { fitApp(); positionFloating(); };
  visualViewport.addEventListener("resize", onView);
  visualViewport.addEventListener("scroll", onView);
}
