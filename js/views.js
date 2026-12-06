"use strict";
// Phones: the table plan and the guest list each get the whole screen, with
// two tabs under the top bar to switch between them. The Guest list tab
// shows how many are unseated and any conflicts.
// On wider screens both show side by side and this does nothing.

const views = (() => {
  const planTab = document.getElementById("planTab");
  const listTab = document.getElementById("listTab");

  const active = () => matchMedia("(max-width: 860px)").matches;

  // "plan" or "list"
  function show(view) {
    document.body.dataset.view = view;
    planTab.setAttribute("aria-selected", String(view === "plan"));
    listTab.setAttribute("aria-selected", String(view === "list"));
    if (view === "list" && active()) selectTable(null); // its options belong to the plan
    viewport.refresh(); // the floor may have been hidden
  }

  planTab.addEventListener("click", () => show("plan"));
  listTab.addEventListener("click", () => show("list"));

  return {
    show,
    get list() { return active() && document.body.dataset.view === "list"; },
    get active() { return active(); },
  };
})();

// "4 unseated · 1 conflict" on the Guest list tab.
function renderTabSummary(unseated, conflicts) {
  const summary = document.getElementById("listTabCount");
  summary.replaceChildren();
  if (unseated) summary.append(el("span", "tab-badge", unseated));
  if (conflicts) {
    const c = el("span", "tab-badge conflict");
    c.innerHTML = ICONS.alert;
    c.append(conflicts);
    c.title = plural(conflicts, "seating conflict");
    summary.append(c);
  }
  summary.title = unseated ? `${unseated} unseated` : "";
}
