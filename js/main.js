"use strict";
// Starts the app: connects the buttons, keyboard shortcuts and screen
// updates, then opens the last event (or a shared plan from a link).

const viewBanner = document.getElementById("viewBanner");

store.subscribe(kind => {
  if (kind === "text") syncText();
  else if (kind === "saved") renderSaveStatus();
  else if (kind === "plan") render();
  else if (kind === "event") showEvent();
});

// A different event (or a shared plan) was opened: reset the screen.
function showEvent() {
  closeCard(false);
  closePicker();
  ui.selectedTableId = null;
  ui.hoverTableId = null;
  viewBanner.hidden = !store.readOnly;
  render();
  renderSaveStatus();
  viewport.fit();
}

viewport.init({
  getBounds: () => store.plan && contentBounds(store.plan),
  onBackgroundClick: () => selectTable(null),
  onChange: () => { positionCard(); positionPicker(); },
});

// ----- Buttons -----

document.getElementById("undo").addEventListener("click", () => store.undo());
document.getElementById("redo").addEventListener("click", () => store.redo());
document.getElementById("shareBtn").addEventListener("click", openShareDialog);
document.getElementById("importBtn").addEventListener("click", startImport);
document.getElementById("capacityBtn").addEventListener("click", editCapacity);
document.getElementById("conflictsBtn").addEventListener("click", () => openConflictsDialog());
document.getElementById("guestListBtn").addEventListener("click", openGuestListDialog);
const feedbackBtn = document.getElementById("feedbackBtn");
feedbackBtn.hidden = !feedbackReady();
feedbackBtn.addEventListener("click", openFeedbackDialog);
const askBtn = document.getElementById("askBtn");
askBtn.hidden = !askReady();
askBtn.addEventListener("click", openAskDialog);
document.getElementById("addTable").addEventListener("click", () => focusTable(addTable(null, viewport.visibleCentre())));


document.getElementById("saveCopy").addEventListener("click", () => {
  store.saveSharedCopy();
  history.replaceState(null, "", location.pathname); // drop the shared plan from the address
  toast("Saved to your events. You can edit it now.");
});

views.show("plan");

// ----- Keyboard -----
// Ctrl+Z / Ctrl+Y undo and redo, except while typing (where the browser's
// own undo applies). Escape closes the top-most thing. With a table
// selected, + and - add and remove a seat.

document.addEventListener("keydown", e => {
  const t = e.target;
  const typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
  if (e.defaultPrevented || isDialogOpen() || typing) return;
  if (e.key === "Escape") {
    if (ui.cardGuestId) closeCard();
    else if (ui.selecting) stopSelecting();
    else { selectTable(null); setHoverTable(null); }
    return;
  }
  if (ui.selectedTableId && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); changeSeats(ui.selectedTableId, 1); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); changeSeats(ui.selectedTableId, -1); return; }
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const key = e.key.toLowerCase();
  if (key === "z") { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
  else if (key === "y") { e.preventDefault(); store.redo(); }
});

// ----- Start -----

async function start() {
  let shared = null;
  try {
    shared = await readShareLink();
  } catch (err) {
    console.error(err);
    toast("Sorry, that share link is damaged or incomplete.");
  }
  const firstVisit = store.init(); // opens the last event
  renderAccount();
  // Ask the browser to keep our saved plans even when it's short of space
  // (and, in Safari, not to clear them after a week away).
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  if (shared) store.viewShared(shared);
  else if (location.hash === "#sample") { // "Try a sample wedding" from the home page
    history.replaceState(null, "", location.pathname);
    openSample();
  } else if (firstVisit) showWelcome({ firstVisit: true });
}

// Pasting a different share link into the address bar.
window.addEventListener("hashchange", () => location.reload());

// Fades out the loading screen once the plan is drawn and the fonts are in
// (or after a second, rather than keep anyone waiting on a slow font).
function showApp() {
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  Promise.race([fonts, new Promise(done => setTimeout(done, 1000))])
    .then(() => requestAnimationFrame(() => document.body.classList.add("ready")));
}

start().finally(showApp);
