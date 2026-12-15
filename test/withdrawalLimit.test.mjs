import assert from "node:assert/strict";
import { test } from "node:test";
import { withdrawalUnlockAt } from "../src/withdrawalLimit.ts";

const DAY = 86_400, day = 20_802, start = day * DAY, now = start + 10 * 3600;
const row = (time, event_name = "EarningsWithdrawn") => ({ event_name, block_timestamp: new Date(time * 1000).toISOString() });

test("unknown while the on-chain record loads", () => assert.equal(withdrawalUnlockAt({ now }), undefined));
test("never withdrawn is allowed", () => assert.equal(withdrawalUnlockAt({ dayIndex: 0, rows: [], now }), 0));
test("two UTC days ago is allowed", () => assert.equal(withdrawalUnlockAt({ dayIndex: day - 2, rows: [], now }), 0));
test("today locks for exactly 24 hours", () => assert.equal(withdrawalUnlockAt({ dayIndex: day, rows: [row(start + 3600)], now }), start + 3600 + DAY));
test("midnight does not reset the limit", () => assert.ok(withdrawalUnlockAt({ dayIndex: day - 1, rows: [row(start - 3600)], now }) > now));
test("yesterday but over 24 hours ago is allowed", () => assert.ok(withdrawalUnlockAt({ dayIndex: day - 1, rows: [row(now - DAY - 1)], now }) < now));
test("uses the newest withdrawal of the day", () => assert.equal(withdrawalUnlockAt({ dayIndex: day, rows: [row(start + 7200), row(start + 60)], now }), start + 7200 + DAY));
test("indexer down stays locked", () => assert.equal(withdrawalUnlockAt({ dayIndex: day, now }), start + 2 * DAY - 1));
test("not indexed yet ignores an older day's withdrawal", () => assert.ok(withdrawalUnlockAt({ dayIndex: day, rows: [row(start - 60)], now }) > now + 12 * 3600));
test("pushed off a full page is bounded by the oldest row", () => assert.equal(withdrawalUnlockAt({ dayIndex: day, rows: Array(50).fill(row(start + 5000, "IncomeCredited")), now }), start + 5000 + DAY));
test("confirmed now locks before chain data refreshes", () => assert.equal(withdrawalUnlockAt({ dayIndex: 0, rows: [], confirmedAt: now, now }), now + DAY));
