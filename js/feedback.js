"use strict";
// The Feedback button: a quick form (a rating, a comment, and an optional
// email), sent to a Google Form so answers land in the owner's Google Forms
// responses. Guest names are never sent; only rough counts about the plan.
//
// To connect a form: in Google Forms, make one with four short-answer or
// paragraph questions, then fill in its address and the entry numbers for
// each question below. (Ask Claude to do this from the form's link.)
// Until then, the Feedback button stays hidden.

const FEEDBACK_FORM = {
  action: "", // https://docs.google.com/forms/d/e/<form id>/formResponse
  fields: {
    rating: "",  // entry.123456789
    message: "", // entry.123456789
    email: "",   // entry.123456789
    context: "", // entry.123456789
  },
};

const feedbackReady = () => FEEDBACK_FORM.action.startsWith("https://docs.google.com/forms/") && !!FEEDBACK_FORM.fields.message;

const RATINGS = [["1", "😞", "Frustrating"], ["2", "🙁", "Not great"], ["3", "😐", "OK"], ["4", "🙂", "Good"], ["5", "😍", "Love it"]];

function openFeedbackDialog() {
  const body = el("div", "dialog-body");
  body.append(el("h2", "serif", "How's it going?"), el("p", null, "Takes 20 seconds. Tell us what works, what's confusing, or what's missing."));

  let rating = "";
  const faces = el("div", "rating");
  faces.setAttribute("role", "radiogroup");
  faces.setAttribute("aria-label", "Rating");
  for (const [value, face, label] of RATINGS) {
    const b = el("button", "rating-btn", face);
    Object.assign(b, { type: "button", title: label });
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "false");
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => {
      rating = value;
      faces.querySelectorAll(".rating-btn").forEach(x => x.setAttribute("aria-checked", String(x === b)));
    });
    faces.append(b);
  }

  const messageField = el("label", "field");
  const message = el("textarea", "input");
  Object.assign(message, { rows: 4, maxLength: 2000, placeholder: "Your thoughts…" });
  messageField.append(el("span", null, "Anything to tell us?"), message);

  const emailField = el("label", "field");
  const email = el("input", "input");
  Object.assign(email, { type: "email", maxLength: 200, placeholder: "you@example.com", autocomplete: "email" });
  emailField.append(el("span", null, "Email, if you'd like a reply (optional)"), email);

  body.append(faces, messageField, emailField);

  const send = textButton("btn primary", "Send feedback", async () => {
    if (!rating && !message.value.trim()) { message.focus(); toast("Pick a face or write a few words first"); return; }
    send.disabled = true;
    send.textContent = "Sending…";
    const ok = await sendFeedback({ rating, message: message.value.trim(), email: email.value.trim() });
    closeDialog();
    toast(ok ? "Thank you! Your feedback was sent." : "Sorry, that didn't send. Please check your connection and try again.");
  });
  openDialog(body, dialogFoot(textButton("btn", "Cancel", closeDialog), send));
  faces.firstChild.focus();
}

// A rough picture of the plan and device, to make sense of the feedback.
// No guest names.
function feedbackContext() {
  const p = store.plan;
  return [
    `guests ${allGuests(p).length}`,
    `unseated ${p.unseated.length}`,
    `tables ${p.tables.length}`,
    `preferences ${p.rules.length}`,
    `conflicts ${ui.conflicts.length}`,
    `screen ${innerWidth}x${innerHeight}`,
    matchMedia("(pointer: coarse)").matches ? "touch" : "mouse",
    store.readOnly ? "shared view" : "editing",
  ].join(", ");
}

// Google Forms doesn't let other sites read its reply, so "no-cors" mode
// sends it without waiting to read the answer. A network failure still
// shows up as an error.
async function sendFeedback({ rating, message, email }) {
  const { fields } = FEEDBACK_FORM;
  const data = new URLSearchParams();
  if (fields.rating) data.append(fields.rating, rating);
  data.append(fields.message, message);
  if (fields.email && email) data.append(fields.email, email);
  if (fields.context) data.append(fields.context, feedbackContext());
  try {
    await fetch(FEEDBACK_FORM.action, { method: "POST", mode: "no-cors", body: data });
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}
