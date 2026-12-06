"use strict";
// The welcome screen for first-time visitors, and the list of seating
// conflicts with one-click fixes.

// ----- Welcome -----
// Shown once, on a first visit: start your own plan, explore the sample,
// or import a guest list.

function showWelcome() {
  const body = el("div", "dialog-body welcome");
  body.append(
    el("h2", "serif", "Welcome to Seat Planner"),
    el("p", null, "Arrange your guests around tables, note who should (and shouldn't) sit together, and we'll flag anything that clashes."),
  );
  const choices = el("div", "welcome-choices");
  const choice = (icon, title, detail, run) => {
    const b = el("button", "welcome-choice");
    b.type = "button";
    b.innerHTML = icon;
    const text = el("span");
    text.append(el("strong", null, title), el("span", null, detail));
    b.append(text);
    b.addEventListener("click", () => { closeDialog(); run(); });
    return b;
  };
  choices.append(
    choice(ICONS.plus, "Start my plan", "One table to begin with. Add guests and tables as you go.", () => editEventName()),
    choice(ICONS.sparkle, "Explore a sample wedding", "36 guests, five tables and a few seating clashes to fix.", openSample),
    choice(ICONS.upload, "Import my guest list", "From Excel, CSV or Numbers.", startImport),
  );
  body.append(choices, el("p", "hint", "Everything saves automatically in this browser."));
  openDialog(body);
  choices.firstChild.focus();
}

function openSample() {
  store.createSampleEvent();
  toast("Sample wedding added");
}

// ----- Seating conflicts -----

function openConflictsDialog() {
  const conflicts = findConflicts(store.plan);
  const body = el("div", "dialog-body");
  body.append(el("h2", "serif", conflicts.length ? plural(conflicts.length, "seating conflict") : "No seating conflicts"));

  if (!conflicts.length) {
    body.append(el("p", null, "Everyone's seating preferences are met."));
  } else {
    body.append(el("p", null, "These preferences aren't met by the plan right now. Pick a fix, or show the table to sort it yourself."));
    const list = el("ul", "conflict-list");
    for (const conflict of conflicts) {
      const item = el("li", "conflict-item");
      const fixes = el("div", "conflict-fixes");
      for (const fix of conflictFixes(conflict)) {
        fixes.append(textButton("btn small" + (fix.label.startsWith("Remove") ? " quiet" : ""), fix.label, () => {
          fix.run();
          openConflictsDialog(); // refresh: the fix may have solved or caused others
        }));
      }
      fixes.append(textButton("btn small quiet", "Show me", () => {
        closeDialog();
        showView("floor");
        focusTable(conflict.a.table.id);
      }));
      item.append(el("p", "conflict-text", describeConflict(conflict)), fixes);
      list.append(item);
    }
    body.append(list);
  }
  openDialog(body, dialogFoot(textButton("btn primary", "Done", closeDialog)));
}
