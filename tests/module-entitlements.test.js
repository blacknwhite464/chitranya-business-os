/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runner uses CommonJS in this repository. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const source = fs.readFileSync(process.cwd() + "/functions/src/index.ts", "utf8");

test("server enforces enabled modules before protected workflows", () => {
  assert.match(source, /async function requireEnabledModule/);
  const expected = {
    listTenantRecords: "collection === \"catalogueItems\" ? \"catalogue\" : \"customers\"",
    createSale: "\"billing\"",
    listTenantSuppliers: "\"inventory\"",
    createCrmContact: "\"crm\"",
    createBooking: "\"bookings\"",
    listStaffSchedules: "\"staff\"",
    createWorkOrder: "\"orders\"",
    createExpense: "\"reports\""
  };
  for (const [handler, module] of Object.entries(expected)) {
    const start = source.indexOf("export const " + handler + " =");
    assert.notEqual(start, -1, "missing handler " + handler);
    const next = source.indexOf("\nexport const ", start + 1);
    const body = source.slice(start, next < 0 ? source.length : next);
    assert.ok(body.includes("requireEnabledModule"), handler + " must enforce module access");
    assert.ok(body.includes(module), handler + " must check the correct module");
  }
});

test("sensitive verticals remain gated until dedicated privacy workflows exist", () => {
  for (const type of ["school", "clinic", "pharmacy"]) {
    const pattern = new RegExp(type + ': \\["staff"\\]');
    assert.match(source, pattern, type + " must expose only the safe staff module");
  }
});
