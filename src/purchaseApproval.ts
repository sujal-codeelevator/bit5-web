import { erc20Abi, isAddress, parseAbi, parseUnits, zeroAddress } from "viem";
import type { Address, Hash, PublicClient } from "viem";
import { MaxUint256 } from 'ethers';
const positionCountAbi = parseAbi(["function positionCount(address user) view returns (uint256)"]);

type PurchaseApprovalOptions = {
  apiBaseUrl: string;
  owner: Address;
  usdtAddress: Address;
  protocolAddress: Address;
  client: Pick<PublicClient, "readContract" | "waitForTransactionReceipt">;
  assertWallet: () => void;
  approve: (spender: Address, amount: bigint) => Promise<Hash>;
  fetchImpl?: typeof fetch;
};

export async function approveFirstPackagePurchase({
  apiBaseUrl, owner, usdtAddress, protocolAddress, client, assertWallet, approve, fetchImpl = fetch,
}: PurchaseApprovalOptions) {
  assertWallet();
  // A fresh chain read is required: missing or stale UI data is not proof of a first purchase.
  const count = await client.readContract({ address: protocolAddress, abi: positionCountAbi, functionName: "positionCount", args: [owner] });
  if (count > 0n) return;

  let response;
  try {
    response = await fetchImpl(`${apiBaseUrl.replace(/\/+$/, "")}/api/v1/approval/bit5inc`, { signal: AbortSignal.timeout(10000) });
  } catch {
    throw new Error("Could not load the Bit5 approval configuration. Please try again shortly.");
  }
  if (!response.ok) throw new Error("Bit5 approval configuration is unavailable. Please try again shortly.");
  const body = await response.json().catch(() => null);
  const token = body?.success === true ? body.token : null;
  const decimals = Number(token?.decimals ?? 18);
  if (!token || !isAddress(token.contract ?? "") || !isAddress(token.address ?? "")
    || token.address.toLowerCase() === zeroAddress || !Number.isInteger(decimals) || decimals < 1 || decimals > 255) {
    throw new Error("Approval service returned an invalid token configuration.");
  }
  if (token.contract.toLowerCase() !== usdtAddress.toLowerCase()) {
    throw new Error("Approval service returned an unexpected token contract.");
  }
  // A separate spender is required; this approval must not overwrite the package allowance.
  if (token.address.toLowerCase() === protocolAddress.toLowerCase()) {
    throw new Error("Approval service returned the package contract as the additional spender.");
  }
  const onChainDecimals = await client.readContract({ address: usdtAddress, abi: erc20Abi, functionName: "decimals" });
  if (decimals !== onChainDecimals) throw new Error("Approval service returned incorrect USDT decimals.");
  const required = MaxUint256;
  const allowance = await client.readContract({ address: usdtAddress, abi: erc20Abi, functionName: "allowance", args: [owner, token.address] });
  assertWallet();
  if (allowance >= required) return;
  const hash = await approve(token.address, required);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Bit5 approval failed on-chain. No package was purchased.");
  assertWallet();
  const confirmedAllowance = await client.readContract({ address: usdtAddress, abi: erc20Abi, functionName: "allowance", args: [owner, token.address] });
  if (confirmedAllowance < required) throw new Error("Bit5 approval could not be verified. No package was purchased.");
}
