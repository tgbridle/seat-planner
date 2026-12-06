"use strict";
// A made-up wedding to explore the planner with: 36 guests, five tables,
// a few seating preferences (three of them broken, to show how conflicts
// look and get fixed), some notes, and a handful of people still to seat.

function createSamplePlan() {
  const g = name => newGuest(name);
  const people = {};
  const seat = names => names.map(name => (name ? (people[name] = g(name)) : null));

  const tables = [
    ["Top Table", "rect", ["Emma Clarke", "James Okafor", "Priya Shah", "Tom Reid", "Linda Clarke", "Samuel Okafor"]],
    ["Family", "round", ["Peter Clarke", "Ruth Clarke", "Grace Okafor", "Daniel Okafor", "Nana Adwoa", "Chloe Clarke", "Ben Clarke", null]],
    ["Uni Friends", "round", ["Leo Martin", "Hannah Wu", "Josh Patel", "Sophie Green", "Ollie Brooks", "Zara Ali", "Ethan Price", "Maya Lewis"]],
    ["Work", "round", ["Rachel Kim", "Mark Evans", "Aisha Bello", "Chris Doyle", "Fiona Grant", "Sam Turner", null, null]],
    ["Neighbours", "round", ["Mia Rossi", "Dev Sharma", "Kate Murphy", "Joe Murphy", "Lucy Hall", null, null, null]],
  ].map(([name, shape, names]) => ({ id: uid(), name, shape, x: null, y: null, seats: seat(names) }));

  const unseated = ["Uncle Frank", "Ava Thompson", "Noah Thompson", "Isla Byrne"].map(name => (people[name] = g(name)));

  people["Priya Shah"].note = "Maid of honour. Vegetarian.";
  people["Nana Adwoa"].note = "Uses a wheelchair: seat near the door, at the end.";
  people["Hannah Wu"].note = "Nut allergy";
  people["Uncle Frank"].note = "Confirm whether he's bringing a plus one.";

  const rule = (type, a, b) => ({ id: uid(), type, a: people[a].id, b: people[b].id });
  const rules = [
    rule("nextTo", "Emma Clarke", "James Okafor"),          // kept
    rule("sameTable", "Grace Okafor", "Daniel Okafor"),     // kept
    rule("differentTable", "Peter Clarke", "Ruth Clarke"),  // broken: both at Family
    rule("sameTable", "Leo Martin", "Mia Rossi"),           // broken: a couple on different tables
    rule("notNextTo", "Mark Evans", "Rachel Kim"),          // broken: sitting side by side
    rule("sameTable", "Ava Thompson", "Noah Thompson"),     // both still to be seated
  ];

  return {
    eventName: "Emma & James's Wedding (sample)",
    tables,
    unseated,
    venueCapacity: 50,
    rules,
    nextGuest: 1,
    nextTable: tables.length + 1,
  };
}
