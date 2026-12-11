"use strict";
// Importing a guest list from a spreadsheet (Excel, CSV, Numbers, ODS).
//
// It looks for the columns it understands by their headings:
//   Name / Guest / Full name     or   First name + Last name
//   Table                        (optional) which table they sit at
//   Group / Category / Circle    (optional) who they are: "Family", "Uni mates"
//   Party / Household            (optional) people to keep together
//   RSVP / Attending / Status    (optional) to leave out people who declined
//   Notes / Dietary / Comments   (optional) kept as the guest's notes
// With no headings, the column with the most different values is the
// names, and a column with a few values repeated many times is the groups.
//
// A pasted list (not from a spreadsheet) can have groups too: a heading line
// ("Family", "Uni friends:", "# Work"), or a label after a name
// ("Sarah Jones - Uni", "Sarah Jones (Uni)"), or "Uni: Sarah, Tom, Priya".
//
// Then it asks where to seat everyone: at the tables from the Table column,
// each group at its own table(s), filling tables automatically, or under
// "Guest list (unseated)".

const SHEET_LIBRARY = {
  // SheetJS, loaded only when someone imports. The integrity hash makes the
  // browser refuse the file if it's ever different from the one we checked.
  src: "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
  integrity: "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT",
};

let sheetLibrary = null;

function loadSheetLibrary() {
  sheetLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SHEET_LIBRARY.src;
    script.integrity = SHEET_LIBRARY.integrity;
    script.crossOrigin = "anonymous";
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => { sheetLibrary = null; reject(new Error("Couldn't load the spreadsheet reader")); };
    document.head.append(script);
  });
  return sheetLibrary;
}

// The first sheet, as rows of cell text.
async function readSpreadsheet(file) {
  const XLSX = await loadSheetLibrary();
  const workbook = XLSX.read(await file.arrayBuffer());
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false })
    .slice(0, MAX_GUESTS + 20)
    .map(row => row.map(cell => cleanText(cell)));
}

// ================= Understanding the sheet =================

const HEADINGS = {
  first: /^(first|given|fore) ?names?$|^first$/,
  last: /^(last|sur|family) ?names?$|^surname$|^last$/,
  name: /^(full |guest |guests |attendee |invitee )?names?$|^guests?$|^name of guest$|^attendees?$|^invitees?$/,
  table: /^table( ?(name|no|number|#|assignment))?$|^seating$/,
  group: /^(party|household|family|invite|invitation|group|groups|guest group|category|categories|circle|side|relationship|connection|how (we|i|they) know them)( ?(name|id|no|number))?$/,
  rsvp: /^rsvp( ?status)?$|^attending$|^response$|^status$/,
  note: /^notes?$|^comments?$|^diet(ary)?( (requirements?|needs|notes))?$|^allerg(y|ies)$|^special requirements?$/,
};
// What the names column is called when the list has no headings.
const NO_HEADING = "the first text column";
const DECLINED = /^(no|n|declined?|not attending|regrets?|can'?t come|cannot attend)$/i;

const headingKey = text => text.toLowerCase().replace(/[^a-z0-9# ]/g, "").replace(/\s+/g, " ").trim();

// Which column holds what, from a heading row. May find no names column.
function matchHeadings(row) {
  const columns = {};
  row.forEach((cell, i) => {
    const key = headingKey(cell);
    for (const [field, pattern] of Object.entries(HEADINGS)) {
      if (columns[field] == null && pattern.test(key)) { columns[field] = i; break; }
    }
  });
  return columns;
}
const hasNames = columns => columns.name != null || columns.first != null;

// Party and household columns hold small groups to sit side by side; any
// other group column ("Group", "Category"...) holds circles of friends.
const HOUSEHOLD = /^(party|household|family|invite|invitation)/;

const columnLetter = i => (i < 26 ? String.fromCharCode(65 + i) : "#" + (i + 1));
const YES_NO = /^(yes|y|no|n|maybe|tbc|tbd|declined?|accepted|attending|not attending|invited|pending)$/i;

// With no headings (or none for names): the names are the text column with
// the most different values, and a group column is another text column
// where a few values repeat (Family, Family, Uni...).
function guessColumns(rows, skip) {
  const stats = [];
  for (const row of rows.slice(0, 200)) {
    row.forEach((cell, i) => {
      if (skip.has(i) || !/\p{L}/u.test(cell)) return;
      const s = (stats[i] ??= { i, filled: 0, values: new Set(), yesNo: 0 });
      s.filled++;
      s.values.add(cell.toLowerCase());
      if (YES_NO.test(cell)) s.yesNo++;
    });
  }
  const text = stats.filter(Boolean);
  if (!text.length) return { name: -1 };
  const most = Math.max(...text.map(s => s.filled));
  const candidates = text.filter(s => s.filled >= most / 2);
  const name = candidates.reduce((best, s) => (s.values.size > best.values.size ? s : best));
  const group = candidates.find(s => s !== name && s.filled >= 4 && s.yesNo < s.filled / 2
    && s.values.size <= Math.max(1, s.filled * 0.6));
  return { name: name.i, group: group?.i };
}

// Returns { guests: [{ name, table, group, groupLabel, declined, note }],
//           columns: { names, table, group, rsvp, note }, households }
function analyzeRows(rows) {
  let headerIndex = -1, columns = null;
  for (let i = 0; i < Math.min(rows.length, 10) && !columns; i++) {
    const found = matchHeadings(rows[i]);
    if (hasNames(found)) { columns = found; headerIndex = i; }
  }
  // Headings, but none for names ("Who", "Group"): the names are guessed.
  if (!columns && rows.length) {
    const found = matchHeadings(rows[0]);
    if (Object.keys(found).length) {
      columns = found;
      headerIndex = 0;
      columns.name = guessColumns(rows.slice(1), new Set(Object.values(found))).name;
    }
  }
  let guessed = false;
  if (!columns) {
    columns = guessColumns(rows, new Set());
    guessed = true;
  }
  const header = rows[headerIndex] || [];
  const cell = (row, field) => (columns[field] == null ? "" : row[columns[field]] || "");

  const guests = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const name = cleanText(cell(row, "name") || [cell(row, "first"), cell(row, "last")].join(" "));
    if (!name) continue;
    guests.push({
      name,
      table: cleanText(cell(row, "table"), 80),
      ...groupOf(cell(row, "group")),
      declined: DECLINED.test(cell(row, "rsvp")),
      note: cleanNote(cell(row, "note")),
    });
    if (guests.length >= MAX_GUESTS) break;
  }

  const described = {};
  const heading = field => (guessed ? "column " + columnLetter(columns[field]) : header[columns[field]] || "");
  if (guessed) described.names = columns.group == null ? NO_HEADING : heading("name");
  else if (columns.name != null) described.names = heading("name") || NO_HEADING;
  else described.names = [heading("first"), heading("last")].filter(Boolean).join(" + ");
  for (const field of ["table", "group", "rsvp", "note"]) {
    if (columns[field] != null) described[field] = heading(field);
  }
  const households = !guessed && columns.group != null && HOUSEHOLD.test(headingKey(header[columns.group] || ""));
  return { guests, columns: described, households };
}

// A group's key (to compare) and label (to show and name tables after).
function groupOf(text) {
  let label = cleanText(text, 60);
  if (!label) return { group: "", groupLabel: "" };
  if (!/\p{Ll}/u.test(label)) label = label.toLowerCase(); // "FAMILY" -> "Family"
  return { group: label.toLowerCase(), groupLabel: label[0].toUpperCase() + label.slice(1) };
}

// ----- Pasted lists with groups -----

// A line that's a group name rather than a guest: "Family", "Uni mates",
// "Work friends", "Bride's side", "Plus ones".
const CATEGORY = new RegExp(
  "^(?:(?:my|our|his|her|their|the|\\p{L}+['\u2019]s?)\\s+)?(?:\\p{L}+\\s+)?"
  + "(?:family|families|relatives|cousins|friends|mates|pals|uni|university|college|school|work|colleagues"
  + "|office|team|neighbou?rs|kids|children|side|plus[ -]?ones?|bridal party|wedding party|bridesmaids"
  + "|groomsmen|ushers|others?|misc|extras?)"
  + "(?:\\s+(?:friends|mates|side|people|crew|group|lot|guests))?$", "iu");
const isCategory = text => text.split(" ").length <= 4 && CATEGORY.test(text);

// A plain pasted list (one guest per line), with any groups it shows.
// Returns the same shape as analyzeRows.
function parseList(text) {
  const lines = text.split(/\r?\n/).slice(0, MAX_GUESTS * 2)
    .map(line => cleanText(line.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, "")));
  const hasLowercase = lines.some(line => /\p{Ll}/u.test(line));
  const entries = [];
  let heading = "";
  for (const line of lines) {
    if (!line) continue;
    let m;
    if ((m = line.match(/^#+\s*(.+)$/)) || (m = line.match(/^(.+?)\s*:$/))) { heading = m[1]; continue; }
    if ((m = line.match(/^([^:]+):\s*(.+)$/))) {
      // "Uni: Sarah, Tom, Priya", "Uni: Sarah" or "Sarah Jones: Uni"
      const [left, right] = [cleanText(m[1]), cleanText(m[2])];
      if (right.includes(",") || isCategory(left)) {
        for (const name of right.split(",")) entries.push({ name: cleanText(name), heading: left });
      } else entries.push({ name: left, label: right, heading });
      continue;
    }
    // Capitals in a list that isn't all capitals, or a group word on its own
    if ((hasLowercase && !/\p{Ll}/u.test(line) && line.split(" ").length <= 4) || isCategory(line)) {
      heading = line;
      continue;
    }
    if ((m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/)) || (m = line.match(/^(.+?)\s*\(([^)]+)\)$/))) {
      entries.push({ name: cleanText(m[1]), label: cleanText(m[2]), heading });
    } else entries.push({ name: line, heading });
  }

  // A label after a name is a group if two or more people share it, or it
  // reads like one ("Uni"); otherwise it's a note ("vegetarian").
  const labelCount = new Map();
  for (const e of entries) if (e.label) labelCount.set(e.label.toLowerCase(), (labelCount.get(e.label.toLowerCase()) || 0) + 1);
  const guests = [];
  for (const e of entries) {
    if (!e.name) continue;
    const labelIsGroup = e.label && (labelCount.get(e.label.toLowerCase()) > 1 || isCategory(e.label));
    guests.push({
      name: e.name,
      table: "",
      ...groupOf(labelIsGroup ? e.label : e.heading),
      declined: false,
      note: e.label && !labelIsGroup ? cleanNote(e.label) : "",
    });
    if (guests.length >= MAX_GUESTS) break;
  }
  return { guests, columns: { names: NO_HEADING }, households: false };
}

// ================= Seating the imported guests =================

// A guest for the plan, with their notes if the file had any.
function importedGuest(g) {
  const guest = newGuest(g.name);
  if (g.note) guest.note = g.note;
  return guest;
}

// Natural order, so "Table 2" comes before "Table 10".
const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

// Matches "3" to a table called "Table 3", and names case-insensitively.
function findTableByLabel(p, label) {
  const key = label.toLowerCase();
  return p.tables.find(t => t.name.toLowerCase() === key || t.name.toLowerCase() === "table " + key);
}

function seatByTableColumn(p, guests) {
  const last = lastTable(p);
  const labels = [...new Set(guests.map(g => g.table).filter(Boolean))].sort(naturalSort);
  for (const label of labels) {
    if (findTableByLabel(p, label)) continue;
    const table = newTable(p, last.shape, last.seats.length);
    table.name = /^\d+$/.test(label) ? "Table " + label : label;
    p.tables.push(table);
  }
  for (const g of guests) {
    if (g.table) seatGuest(findTableByLabel(p, g.table), importedGuest(g));
    else p.unseated.push(importedGuest(g));
  }
}

// Fills empty seats in table order, adding tables like the last one as
// needed. With keepGroups, people in the same party sit together (a party
// bigger than a table is split across tables). Tables in later are only
// used once the others are full.
function seatAutomatically(p, guests, keepGroups, later = new Set()) {
  const last = lastTable(p);
  const size = last.seats.length;
  const units = [];
  const byGroup = new Map();
  for (const g of guests) {
    if (keepGroups && g.group) {
      if (!byGroup.has(g.group)) { byGroup.set(g.group, []); units.push(byGroup.get(g.group)); }
      byGroup.get(g.group).push(g);
    } else {
      units.push([g]);
    }
  }
  for (const unit of units) {
    for (let i = 0; i < unit.length; i += size) {
      const chunk = unit.slice(i, i + size);
      const fits = t => freeSeats(t) >= chunk.length;
      let table = p.tables.find(t => !later.has(t.id) && fits(t)) || p.tables.find(fits);
      if (!table) {
        table = newTable(p, last.shape, size);
        p.tables.push(table);
      }
      for (const g of chunk) seatGuest(table, importedGuest(g));
    }
  }
}

// Each group at its own table, named after it ("Family"), using tables of the
// usual size. A group too big for one table is shared evenly across several
// ("Family 1", "Family 2"). Empty tables that still have their starting
// name ("Table 1") are used first. Anyone without a group fills empty seats,
// at the other tables first.
function seatByGroup(p, guests) {
  const size = lastTable(p).seats.length;
  const shape = lastTable(p).shape;
  const groups = new Map();
  const ungrouped = [];
  for (const g of guests) {
    if (!g.group) { ungrouped.push(g); continue; }
    if (!groups.has(g.group)) groups.set(g.group, { label: g.groupLabel, members: [] });
    groups.get(g.group).members.push(g);
  }
  const used = new Set();
  const nameTaken = name => p.tables.some(t => t.name.toLowerCase() === name.toLowerCase());
  for (const { label, members } of groups.values()) {
    const count = Math.ceil(members.length / size);
    for (let k = 0, start = 0; k < count; k++) {
      const take = Math.ceil((members.length - start) / (count - k));
      const chunk = members.slice(start, start += take);
      const name = count === 1 ? label : `${label} ${k + 1}`;
      let table = p.tables.find(t => !used.has(t.id) && t.name.toLowerCase() === name.toLowerCase() && freeSeats(t) >= chunk.length)
        || p.tables.find(t => !used.has(t.id) && /^Table \d+$/.test(t.name) && freeSeats(t) === t.seats.length && t.seats.length >= chunk.length);
      if (table) {
        if (!nameTaken(name)) table.name = name;
      } else {
        table = newTable(p, shape, size);
        let n = 2, unique = name;
        while (nameTaken(unique)) unique = `${name} (${n++})`;
        table.name = unique;
        p.tables.push(table);
      }
      used.add(table.id);
      for (const g of chunk) seatGuest(table, importedGuest(g));
    }
  }
  seatAutomatically(p, ungrouped, false, used);
}

// Spreads everyone evenly over a chosen number of tables, made just big
// enough (one big table by default). Empty tables that still have their
// starting name ("Table 1") are used first. With keepGroups, people in the
// same party stay at the same table where they fit.
function seatAtTables(p, guests, count, keepGroups) {
  if (!guests.length) return;
  const shape = lastTable(p).shape;
  const size = Math.min(MAX_SEATS, Math.ceil(guests.length / count));
  const spare = p.tables.filter(t => /^Table \d+$/.test(t.name) && guestsOf(t).length === 0);
  const tables = [];
  for (let i = 0; i < count; i++) {
    let table = spare.shift();
    if (table) {
      // A bigger table may no longer fit where it was, so find it a new spot.
      if (size > table.seats.length) Object.assign(table, { x: null, y: null });
      table.seats = Array(size).fill(null);
      delete table.ends;
    } else {
      table = newTable(p, shape, size);
      p.tables.push(table);
    }
    tables.push(table);
  }
  const units = [];
  const byGroup = new Map();
  for (const g of guests) {
    if (keepGroups && g.group) {
      if (!byGroup.has(g.group)) { byGroup.set(g.group, []); units.push(byGroup.get(g.group)); }
      byGroup.get(g.group).push(g);
    } else units.push([g]);
  }
  // In list order, so people listed together sit together: the first table
  // takes its share, then the next. A party that won't fit at the current
  // table starts the next one, if there's room there.
  const share = i => Math.floor(guests.length / count) + (i < guests.length % count ? 1 : 0);
  let i = 0;
  for (const unit of units) {
    const seated = () => guestsOf(tables[i]).length;
    while (i < count - 1 && (seated() >= share(i) || (seated() > 0 && seated() + unit.length > size))) i++;
    let rest = unit;
    for (let j = i; rest.length && j < i + count; j++) {
      const table = tables[j % count];
      const here = rest.slice(0, freeSeats(table));
      for (const g of here) seatGuest(table, importedGuest(g));
      rest = rest.slice(here.length);
    }
    if (rest.length) seatAutomatically(p, rest, false); // never lose anyone
  }
}

// Works out which guests will actually be added, given the choices made.
function prepareImport(p, guests, { replace, skipDeclined }) {
  const existing = new Set(replace ? [] : allGuests(p).map(g => g.name.toLowerCase()));
  const declined = skipDeclined ? guests.filter(g => g.declined) : [];
  const fresh = guests.filter(g => !(skipDeclined && g.declined));
  const added = fresh.filter(g => !existing.has(g.name.toLowerCase()));
  return { added, duplicates: fresh.length - added.length, declined: declined.length };
}

function importGuests(guests, options) {
  const prepared = prepareImport(store.plan, guests, options);
  store.commit(p => {
    if (options.replace) {
      for (const t of p.tables) t.seats = t.seats.map(() => null);
      p.unseated = [];
    }
    if (options.mode === "table") seatByTableColumn(p, prepared.added);
    else if (options.mode === "group") seatByGroup(p, prepared.added);
    else if (options.mode === "tables") seatAtTables(p, prepared.added, options.tableCount, options.keepGroups);
    else if (options.mode === "auto") seatAutomatically(p, prepared.added, options.keepGroups);
    else p.unseated.push(...prepared.added.map(g => importedGuest(g)));
  });
  viewport.fit();
  toast(`Imported ${plural(prepared.added.length, "guest")}`, { label: "Undo", run: () => store.undo() });
}

// ================= The import dialog =================

const fileInput = document.getElementById("importFile");

// Placeholder guests ("Guest 1", "Guest 2"...) are fine to replace.
const onlyPlaceholders = p => allGuests(p).every(g => /^Guest \d+$/.test(g.name));

// Step 1: paste a list (the quickest way, and the natural one on a phone),
// or choose a file.
function startImport() {
  const body = el("div", "dialog-body");
  const paste = el("textarea", "input paste-box");
  Object.assign(paste, {
    rows: 7,
    placeholder: "Family\nJane Smith\nJohn Smith\n\nUni friends\nPriya Patel\n…",
    spellcheck: false,
  });
  paste.setAttribute("aria-label", "Guest list");

  const go = textButton("btn primary", "Continue", () => {
    const result = paste.value.includes("\t") ? analyzeRows(rowsFromText(paste.value)) : parseList(paste.value);
    if (!result.guests.length) { toast("No names found. Put one guest on each line."); return; }
    showImportDialog("your list", result);
  });
  go.disabled = true;
  paste.addEventListener("input", () => { go.disabled = !paste.value.trim(); });
  paste.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !go.disabled) go.click(); });

  const fileRow = el("div", "file-row");
  fileRow.append(
    labelButton("btn", ICONS.upload, "Choose a file", () => fileInput.click()),
    el("span", "hint", "Excel, CSV or Numbers"),
  );
  const template = textButton("link-btn", "Download a template", downloadTemplate);
  template.title = "A sample spreadsheet with the columns filled in";

  body.append(
    el("h2", "serif", "Add your guest list"),
    el("p", null, "Paste your guests below, one per line. To seat groups together, put a heading like "
      + "\u201cFamily\u201d or \u201cUni friends\u201d above each group. Rows copied from Excel or Google Sheets "
      + "work too, including columns like Group, Table, RSVP and Notes."),
    paste,
    el("div", "or-divider", "or"),
    fileRow,
    el("p", "hint", "You'll see what was found before anything changes. Need a starting point? "),
  );
  body.lastChild.append(template);
  openDialog(body, dialogFoot(textButton("btn", "Cancel", closeDialog), go));
  // With a mouse, ready to paste. On a phone the browser focuses the box by
  // itself when the window opens, which pops the keyboard up over it: undo that.
  if (mousePointer.matches) paste.focus();
  else paste.blur();
}

// Rows copied from a spreadsheet, as rows of cells (tabs between cells).
function rowsFromText(text) {
  return text.split(/\r?\n/).filter(line => line.trim()).slice(0, MAX_GUESTS + 20)
    .map(line => line.split("\t").map(cell => cleanText(cell)));
}

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = ""; // so choosing the same file again still counts as a change
  if (!file) return;
  const reading = el("div", "dialog-body");
  reading.append(el("h2", "serif", "Reading " + file.name + "…"));
  openDialog(reading, dialogFoot());
  let rows;
  try {
    rows = await readSpreadsheet(file);
  } catch (err) {
    console.error(err);
    closeDialog();
    toast(navigator.onLine === false
      ? "You're offline. The spreadsheet reader needs an internet connection."
      : "Sorry, that file couldn't be read. Try saving it as .xlsx or .csv.");
    return;
  }
  const result = analyzeRows(rows);
  if (!result.guests.length) {
    closeDialog();
    toast("No guest names found in that file.");
    return;
  }
  showImportDialog(file.name, result);
});

function radio(name, value, title, detail, checked) {
  const label = el("label", "choice");
  const input = el("input");
  Object.assign(input, { type: "radio", name, value, checked });
  const text = el("div");
  text.append(el("strong", null, title), el("span", null, detail));
  label.append(input, text);
  return label;
}

function checkbox(text, checked) {
  const label = el("label", "check");
  const input = el("input");
  Object.assign(input, { type: "checkbox", checked });
  label.append(input, el("span", null, text));
  return { label, input };
}

function showImportDialog(fileName, { guests, columns, households }) {
  const p = store.plan;
  const tableLabels = new Set(guests.map(g => g.table).filter(Boolean));
  // Each group's label and size, in the order they first appear
  const groupSizes = new Map();
  for (const g of guests) {
    if (!g.group) continue;
    const entry = groupSizes.get(g.group) || { label: g.groupLabel, count: 0 };
    entry.count++;
    groupSizes.set(g.group, entry);
  }
  const groups = new Set(groupSizes.keys());
  const ungrouped = guests.filter(g => !g.group).length;
  const declinedCount = guests.filter(g => g.declined).length;

  const body = el("div", "dialog-body");
  body.append(el("h2", "serif", "Import guests"));

  // What we found
  const found = el("p", "found");
  found.append("Found ", el("strong", null, plural(guests.length, "guest")), " in " + fileName);
  if (groups.size) found.append(", in ", el("strong", null, plural(groups.size, "group")));
  found.append(".");
  const preview = el("div", "preview");
  for (const g of guests.slice(0, 12)) preview.append(el("span", "chip", g.name));
  if (guests.length > 12) preview.append(el("span", "chip more", `and ${guests.length - 12} more`));
  const usedColumns = [`Names from "${columns.names}"`];
  if (columns.table) usedColumns.push(`tables from "${columns.table}"`);
  if (columns.group) usedColumns.push(`groups from "${columns.group}"`);
  if (columns.rsvp) usedColumns.push(`RSVPs from "${columns.rsvp}"`);
  if (columns.note) usedColumns.push(`notes from "${columns.note}"`);
  body.append(found);
  // A plain list of names needs no explanation of where they came from.
  if (usedColumns.length > 1 || columns.names !== NO_HEADING) body.append(el("p", "hint", usedColumns.join(", ") + "."));
  if (groups.size) {
    // "Family 12 · Uni mates 8 · No group 3"
    const groupList = el("div", "preview group-preview");
    for (const { label, count } of groupSizes.values()) {
      const chip = el("span", "chip group-chip", label);
      chip.append(el("span", "chip-count", String(count)));
      groupList.append(chip);
    }
    if (ungrouped) {
      const chip = el("span", "chip more", "No group");
      chip.append(el("span", "chip-count", String(ungrouped)));
      groupList.append(chip);
    }
    body.append(groupList);
  } else body.append(preview);

  // Where to seat them
  const seating = el("div", "dialog-section");
  seating.append(el("h3", null, "Where should they sit?"));
  // Circles of friends each get a table; households just sit together.
  const mode = tableLabels.size ? "table" : groups.size && !households ? "group" : "tables";
  if (tableLabels.size) {
    seating.append(radio("mode", "table", "Use the table column",
      `Seats people at ${plural(tableLabels.size, "table")} from your file, adding any that don't exist yet.`, true));
  }
  const last = lastTable(p);
  // "Seat them at 1 table of 30" with a − / + for how many tables
  const tablesChoice = (() => {
    const label = radio("mode", "tables", "Seat them at new tables", "", mode === "tables");
    const detail = label.querySelector("span");
    const counter = stepper("How many tables", 1, 1, () => tableCount, v => { tableCount = v; update(); });
    counter.row.classList.add("import-stepper");
    label.querySelector("div").append(counter.row);
    return { label, detail, counter };
  })();
  if (groups.size) {
    const big = [...groupSizes.values()].some(g => g.count > last.seats.length);
    seating.append(radio("mode", "group", "Seat each group at its own table",
      `Tables of ${last.seats.length} named after each group`
      + (big ? `, with bigger groups shared across tables` : "")
      + (ungrouped ? `. Anyone without a group fills the empty seats.` : "."), mode === "group"));
  }
  seating.append(
    tablesChoice.label,
    radio("mode", "auto", "Fill the empty seats",
      `Uses the empty seats at your tables, then adds tables of ${last.seats.length} as needed.`, false),
    radio("mode", "none", "Don't seat them yet", "Everyone goes on the unseated guest list for you to arrange.", false),
  );
  const keepGroups = checkbox(`Keep each group together (${plural(groups.size, "group")} found)`, true);
  if (groups.size) seating.append(keepGroups.label);
  body.append(seating);

  // Options
  const options = el("div", "dialog-section");
  options.append(el("h3", null, "Options"));
  const replace = checkbox("Replace the guests already in this plan", onlyPlaceholders(p));
  const skipDeclined = checkbox(`Leave out ${plural(declinedCount, "guest")} who declined`, true);
  options.append(replace.label);
  if (declinedCount) options.append(skipDeclined.label);
  const note = el("p", "hint");
  options.append(note);
  body.append(options);

  let tableCount = 1;
  const chosen = () => ({
    mode: body.querySelector("input[name=mode]:checked").value,
    tableCount,
    keepGroups: groups.size > 0 && keepGroups.input.checked,
    replace: replace.input.checked,
    skipDeclined: declinedCount > 0 && skipDeclined.input.checked,
  });

  const go = textButton("btn primary", "", () => {
    closeDialog();
    importGuests(guests, chosen());
  });

  // Keep the button and note in step with the choices.
  const update = () => {
    const opts = chosen();
    const { added, duplicates } = prepareImport(p, guests, opts);
    keepGroups.label.hidden = opts.mode !== "auto" && opts.mode !== "tables";
    // How many tables: from as few as fit (100 seats each) to one each
    const n = added.length;
    const fewest = Math.max(1, Math.ceil(n / MAX_SEATS)), most = Math.max(1, Math.min(n, MAX_BULK_TABLES));
    tableCount = clamp(tableCount, fewest, most);
    tablesChoice.counter.setRange(fewest, most);
    tablesChoice.counter.refresh();
    const size = Math.ceil(n / tableCount) || 1;
    tablesChoice.detail.textContent = tableCount === 1
      ? `One table of ${plural(size, "seat")}. Add more tables to spread people out.`
      : `${tableCount} tables of ${plural(size, "seat")}, with people shared evenly.`;
    tablesChoice.counter.row.hidden = opts.mode !== "tables";
    go.textContent = `Import ${plural(added.length, "guest")}`;
    go.disabled = added.length === 0;
    note.textContent = duplicates ? `${plural(duplicates, "guest is", "guests are")} already in your plan and will be skipped.` : "";
  };
  body.addEventListener("change", update);
  update();

  openDialog(body, dialogFoot(textButton("btn", "Cancel", closeDialog), go));
  go.focus();
}

function downloadTemplate() {
  const csv = [
    "First name,Last name,Group,Table,RSVP,Notes",
    "Jane,Smith,Family,1,Yes,Vegetarian",
    "John,Smith,Family,1,Yes,",
    "Priya,Patel,Uni friends,2,Yes,Nut allergy",
    "Tom,Brown,Uni friends,,No,",
  ].join("\r\n");
  downloadFile("guest-list-template.csv", csv, "text/csv");
}
