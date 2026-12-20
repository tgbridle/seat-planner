"use strict";
// The event name in the top bar, the menu for switching between events,
// the "+" new event button, the "Saved" indicator, and the account menu
// (with backups).

const editEventName = () => startEdit(eventNameEl, () => store.plan.eventName, renameEvent);
eventNameEl.addEventListener("click", editEventName);

const eventMenu = bindPopover(document.getElementById("eventSwitch"), document.getElementById("eventMenu"), fillEventMenu);

// A new, empty event, then the starter menu (own plan, sample or guest list).
function newEvent() {
  store.createEvent();
  showWelcome();
}
document.getElementById("newEvent").addEventListener("click", newEvent);

function fillEventMenu(menu) {
  const list = el("ul", "event-list");
  for (const event of store.events) {
    const row = el("li", "event-row");
    row.classList.toggle("current", event.id === store.eventId);

    const open = el("button", "event-open");
    open.type = "button";
    open.append(el("span", "event-title", event.name), el("span", "event-meta", "Edited " + timeAgo(event.updatedAt)));
    open.addEventListener("click", () => { eventMenu.close(); store.openEvent(event.id); });

    row.append(
      open,
      iconButton("icon-btn small", ICONS.copy, "Duplicate", () => { eventMenu.close(); store.duplicateEvent(event.id); toast("Event duplicated"); }),
      iconButton("icon-btn small", ICONS.trash, "Delete", () => { eventMenu.close(); deleteEvent(event); }),
    );
    list.append(row);
  }

  const create = labelButton("menu-item", ICONS.plus, "New event", () => { eventMenu.close(); newEvent(); });
  const sample = labelButton("menu-item", ICONS.sparkle, "Explore a sample wedding", () => { eventMenu.close(); openSample(); });
  menu.replaceChildren(el("div", "menu-label", "Your events"), list, el("div", "menu-divider"), create, sample);
}

async function deleteEvent(event) {
  const ok = await confirmDialog({
    title: "Delete this event?",
    message: `"${event.name}" and its seating plan will be deleted. This can't be undone.`,
    confirmText: "Delete event",
    danger: true,
  });
  if (ok) {
    const fresh = store.deleteEvent(event.id);
    toast("Event deleted");
    if (fresh) showWelcome(); // that was the last one, so a new event starts
  }
}

const accountMenu = bindPopover(document.getElementById("accountBtn"), document.getElementById("accountMenu"), fillAccountMenu);

function fillAccountMenu(menu) {
  const backup = labelButton("menu-item", ICONS.download, "Download a backup", () => { accountMenu.close(); downloadBackup(); });
  const restore = labelButton("menu-item", ICONS.upload, "Restore from a backup", () => { accountMenu.close(); restoreFile.click(); });
  // The pill goes inside the label, so it can move under the words on narrow screens
  const signInLabel = el("span", null, "Sign in to save online ");
  signInLabel.append(el("span", "soon", "Coming soon"));
  const signIn = labelButton("menu-item", ICONS.logout, signInLabel);
  signIn.disabled = true;
  menu.replaceChildren(
    el("div", "menu-label", "Your plans"),
    el("p", "menu-note", "Plans save automatically in this browser on this device. Download a backup to keep a copy, or to move your plans to another device."),
    backup,
    restore,
    el("div", "menu-divider"),
    signIn,
  );
}

function renderAccount() {
  const button = document.getElementById("accountBtn");
  button.innerHTML = ICONS.person;
  button.title = "Your plans and backups";
}

// ----- Backups -----
// A file holding every event, which can be restored here or on another
// device. Restoring adds the events alongside the ones already here.

const BACKUP_APP = "seat-planner";
const restoreFile = document.getElementById("restoreFile");

function downloadBackup() {
  const events = store.exportAll();
  const backup = { app: BACKUP_APP, version: 1, savedAt: new Date().toISOString(), events };
  const date = new Date().toISOString().slice(0, 10);
  downloadFile(`seat-planner-backup-${date}.json`, JSON.stringify(backup), "application/json");
  toast(`Backup downloaded (${plural(events.length, "event")})`);
}

restoreFile.addEventListener("change", async () => {
  const file = restoreFile.files[0];
  restoreFile.value = "";
  if (!file) return;
  let backup = null;
  try {
    if (file.size > 20_000_000) throw new Error("too big");
    backup = JSON.parse(await file.text());
  } catch { /* handled below */ }
  const plans = backup && backup.app === BACKUP_APP && Array.isArray(backup.events) ? backup.events : null;
  if (!plans) { toast("That file isn't a Seat Planner backup."); return; }
  const added = store.importAll(plans);
  toast(added ? `Restored ${plural(added, "event")}` : "There were no plans in that backup.");
});

// "Saved" with a tick, or a warning if the browser wouldn't store it.
function renderSaveStatus() {
  const status = document.getElementById("saveStatus");
  status.classList.toggle("error", store.saveFailed);
  if (store.saveFailed) {
    status.innerHTML = ICONS.alert;
    status.append(el("span", "text", "Not saved"));
    status.title = "Your browser wouldn't save this plan. Its storage may be full or switched off.";
  } else {
    status.innerHTML = ICONS.check;
    status.append(el("span", "text", "Saved"));
    status.title = store.lastSaved ? "All changes saved " + timeAgo(store.lastSaved) : "All changes saved";
  }
}
