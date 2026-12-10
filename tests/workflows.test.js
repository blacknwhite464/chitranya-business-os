/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runner uses CommonJS in this repository. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const source = fs.readFileSync(process.cwd() + "/functions/src/index.ts", "utf8");

test("staff work order mutations are limited to created or assigned records", () => {
  const start = source.indexOf("export const updateWorkOrder =");
  const end = source.indexOf("\nexport const ", start + 1);
  const body = source.slice(start, end < 0 ? source.length : end);
  assert.match(body, /role === "staff".*createdBy.*assignedStaffUid/s);
  assert.match(body, /permission-denied/);
});

test("booking assignment checks both approved leave and configured shifts", () => {
  const start = source.indexOf("export const updateBooking =");
  const end = source.indexOf("\nexport const ", start + 1);
  const body = source.slice(start, end < 0 ? source.length : end);
  assert.match(body, /staffLeave/);
  assert.match(body, /staffShifts/);
  assert.match(body, /overlapping booking/);
});
