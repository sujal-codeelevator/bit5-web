import assert from "node:assert/strict";
import { test } from "node:test";
import { approveFirstPackagePurchase } from "../src/purchaseApproval.ts";

const owner = "0x1111111111111111111111111111111111111111";
const usdtAddress = "0x2222222222222222222222222222222222222222";
const protocolAddress = "0x3333333333333333333333333333333333333333";
const spender = "0x4444444444444444444444444444444444444444";
const required = 100000000000000000n;
function setup({ count = 0n, allowance = 0n, status = "success", token = {}, fetchError = false, approveError = false, confirmedAllowance = required } = {}) {
  const calls = [];
  let approved = false;
  const options = {
    owner, usdtAddress, protocolAddress, apiBaseUrl: "https://api.example/",
    assertWallet() { calls.push("wallet"); },
    async fetchImpl(url) {
      calls.push("config");
      assert.equal(url, "https://api.example/api/v1/approval/bit5inc");
      if (fetchError) throw new Error("offline");
      return Response.json({ success: true, token: { contract: usdtAddress, address: spender, decimals: 18, ...token } });
    },
    client: {
      async readContract({ functionName, args }) {
        calls.push(functionName);
        if (functionName === "positionCount") { assert.equal(args[0], owner); return count; }
        if (functionName === "decimals") return 18;
        if (functionName === "allowance") { assert.deepEqual(args, [owner, spender]); return approved ? confirmedAllowance : allowance; }
        throw new Error("Unexpected contract read");
      },
      async waitForTransactionReceipt() { calls.push("receipt"); return { status }; },
    },
    async approve(address, amount) {
      calls.push("approve");
      assert.equal(address, spender);
      assert.equal(amount, required);
      if (approveError) throw new Error("User rejected request");
      approved = true;
      return `0x${"a".repeat(64)}`;
    },
  };
  return { calls, options };
}

test("first purchase approves exactly 0.1 USDT and waits before purchase can continue", async () => {
  const { calls, options } = setup();
  await approveFirstPackagePurchase(options);
  calls.push("activate");
  assert.deepEqual(calls.filter(x => x !== "wallet"), ["positionCount", "config", "decimals", "allowance", "approve", "receipt", "allowance", "activate"]);
});
test("returning buyer skips both service and approval", async () => {
  const { calls, options } = setup({ count: 1n, fetchError: true });
  await approveFirstPackagePurchase(options);
  assert.deepEqual(calls, ["wallet", "positionCount"]);
});
test("existing sufficient allowance skips another signature on retry", async () => {
  const { calls, options } = setup({ allowance: required });
  await approveFirstPackagePurchase(options);
  assert.ok(!calls.includes("approve"));
});
for (const [name, overrides, error] of [
  ["service failure", { fetchError: true }, /Could not load/],
  ["wrong token", { token: { contract: owner } }, /unexpected token/],
  ["wrong decimals", { token: { decimals: 6 } }, /incorrect USDT decimals/],
  ["zero decimals", { token: { decimals: 0 } }, /invalid token/],
  ["zero spender", { token: { address: `0x${"0".repeat(40)}` } }, /invalid token/],
  ["package spender", { token: { address: protocolAddress } }, /additional spender/],
  ["wallet rejection", { approveError: true }, /rejected/],
  ["approval revert", { status: "reverted" }, /failed on-chain/],
  ["unverified allowance", { confirmedAllowance: 0n }, /could not be verified/],
]) {
  test(`${name} stops the purchase`, async () => {
    const { calls, options } = setup(overrides);
    await assert.rejects(async () => {
      await approveFirstPackagePurchase(options);
      calls.push("activate");
    }, error);
    assert.ok(!calls.includes("activate"));
  });
}
test("wallet change while loading prevents approval", async () => {
  const { calls, options } = setup();
  let checks = 0;
  options.assertWallet = () => { if (++checks > 1) throw new Error("Wallet changed"); };
  await assert.rejects(approveFirstPackagePurchase(options), /Wallet changed/);
  assert.ok(!calls.includes("approve"));
});
test("failed position lookup does not fall back to a first purchase", async () => {
  const { calls, options } = setup();
  options.client.readContract = async () => { throw new Error("RPC unavailable"); };
  await assert.rejects(approveFirstPackagePurchase(options), /RPC unavailable/);
  assert.ok(!calls.includes("config"));
});
