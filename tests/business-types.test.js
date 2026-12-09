/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(process.cwd() + "/src/lib/business-types.ts", "utf8");

test("catalogue includes supported business verticals", () => {
  for (const id of ["school","restaurant","hotel","hardware","clinic","pharmacy","gym","travel","consultancy","vehicle-rental","laundry","repair-workshop","electronics-repair","real-estate","custom"]) {
    assert.ok(source.includes('id:"' + id + '"'), "missing " + id);
  }
});

test("catalogue includes shared modules and workflow definitions", () => {
  assert.match(source, /const common/);
  assert.match(source, /workflows:/);
});
