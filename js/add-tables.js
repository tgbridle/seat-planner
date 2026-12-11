"use strict";
// The arrow beside "Add table": add one or several tables at once,
// choosing their shape and number of seats. It starts from the last table
// added, and offers to work out how many tables the unseated guests need.

const addTablesMenu = bindPopover(document.getElementById("chooseShape"), document.getElementById("shapeMenu"), fillAddTables);
const MAX_BULK_TABLES = 50;

function fillAddTables(panel) {
  const p = store.plan;
  const last = lastTable(p);
  const choice = { shape: last ? last.shape : "rect", seats: last ? last.seats.length : 8, count: 1 };

  const shapes = el("div", "shape-picker");
  const shapeButtons = SHAPES.map(shape => {
    const b = el("button", "shape-opt");
    b.type = "button";
    b.innerHTML = ICONS[shape];
    b.append(SHAPE_NAMES[shape]);
    b.addEventListener("click", () => { choice.shape = shape; update(); });
    shapes.append(b);
    return [shape, b];
  });

  const seats = stepper("Seats per table", 1, MAX_SEATS, () => choice.seats, v => { choice.seats = v; update(); });
  const count = stepper("How many tables", 1, MAX_BULK_TABLES, () => choice.count, v => { choice.count = v; update(); });
  const quick = el("div", "quick-picks");
  for (const n of [1, 5, 10]) quick.append(textButton("chip quick", String(n), () => { choice.count = n; update(); }));
  count.row.append(quick);

  // "Seat my 12 unseated guests: 2 tables"
  const suggest = textButton("suggest", "", () => { choice.count = tablesNeeded(); update(); });
  const tablesNeeded = () => clamp(Math.ceil(p.unseated.length / choice.seats), 1, MAX_BULK_TABLES);

  const add = textButton("btn primary add-go", "", () => {
    addTablesMenu.close();
    const ids = addTables(choice.count, choice.shape, choice.seats, viewport.visibleCentre());
    if (ids.length === 1) focusTable(ids[0]);
    else viewport.fit();
    toast(`Added ${plural(ids.length, "table")}`, { label: "Undo", run: () => store.undo() });
  });

  function update() {
    for (const [shape, b] of shapeButtons) b.setAttribute("aria-pressed", String(shape === choice.shape));
    seats.refresh();
    count.refresh();
    quick.querySelectorAll(".quick").forEach(b => b.classList.toggle("active", Number(b.textContent) === choice.count));
    suggest.hidden = p.unseated.length === 0;
    suggest.textContent = `Seat my ${plural(p.unseated.length, "unseated guest")}: ${plural(tablesNeeded(), "table")}`;
    const total = choice.count * choice.seats;
    add.textContent = `Add ${plural(choice.count, "table")} (${plural(total, "seat")})`;
  }

  panel.replaceChildren(el("div", "menu-label", "Add tables"), shapes, seats.row, count.row, suggest, add);
  update();
}

// A "− [n] +" control. get/set read and change the value.
function stepper(label, min, max, get, set) {
  const row = el("div", "stepper-row");
  const input = el("input", "stepper-input");
  Object.assign(input, { type: "number", min, max, step: 1, inputMode: "numeric" });
  input.setAttribute("aria-label", label);
  const apply = v => set(clamp(Math.round(v) || min, min, max));
  const less = iconButton("icon-btn small stepper-btn", ICONS.minus, "Fewer", () => apply(get() - 1));
  const more = iconButton("icon-btn small stepper-btn", ICONS.plus, "More", () => apply(get() + 1));
  input.addEventListener("change", () => apply(Number(input.value)));
  input.addEventListener("keydown", e => e.stopPropagation()); // typing here mustn't trigger shortcuts
  const box = el("div", "stepper");
  box.append(less, input, more);
  row.append(el("span", "stepper-label", label), box);
  return {
    row,
    setRange(lo, hi) { min = lo; max = hi; input.min = lo; input.max = hi; },
    refresh() {
      input.value = get();
      less.disabled = get() <= min;
      more.disabled = get() >= max;
    },
  };
}
