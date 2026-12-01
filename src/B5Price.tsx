import { useQuery } from "@tanstack/react-query";
import { createPublicClient, formatUnits, http, parseAbi } from "viem";
import { bsc } from "viem/chains";
import { b5Address, usdtAddress } from "./config";

const pair = "0x5aC4160e163aA097961e7B5A7754A0eE871d996d";
const abi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 timestamp)",
]);
const client = createPublicClient({
  chain: bsc,
  transport: http("https://bsc-rpc.publicnode.com", { timeout: 8_000 }),
});

async function loadPrice() {
  const [token0, token1, reserves] = await Promise.all([
    client.readContract({ address: pair, abi, functionName: "token0" }),
    client.readContract({ address: pair, abi, functionName: "token1" }),
    client.readContract({ address: pair, abi, functionName: "getReserves" }),
  ]);
  const usdt = usdtAddress.toLowerCase();
  const b5 = b5Address.toLowerCase();
  const tokens = [token0.toLowerCase(), token1.toLowerCase()];
  const usdtIndex = tokens.indexOf(usdt);
  const b5Index = tokens.indexOf(b5);
  if (usdtIndex < 0 || b5Index < 0 || usdtIndex === b5Index) {
    throw new Error("Unexpected pool tokens");
  }

  const [reserve0, reserve1] = reserves;
  const [usdtReserve, b5Reserve] = usdtIndex === 0
    ? [reserve0, reserve1]
    : [reserve1, reserve0];
  if (usdtReserve === 0n || b5Reserve === 0n) throw new Error("Pool has no liquidity");
  // Both BSC tokens use 18 decimals, so their reserve ratio is USDT per B5.
  return Number(formatUnits((usdtReserve * 10n ** 18n) / b5Reserve, 18));
}

export function B5Price({ compact = false }: { compact?: boolean }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ["b5-pancakeswap-v2-price", pair],
    queryFn: loadPrice,
    refetchInterval: 30_000,
    staleTime: 20_000,
    retry: 1,
  });
  let value = "Unavailable";
  if (isPending) value = "Loading…";
  if (!isError && data !== undefined) {
    value = `${data.toLocaleString("en-US", { maximumSignificantDigits: 5 })} USDT`;
  }

  return <div className={compact ? "b5-live-price b5-live-price-compact" : "b5-live-price"}>
    <span>B5 Token price</span>
    <strong>{value}</strong>
    {!compact && <small>PancakeSwap V2 · USDT per B5</small>}
  </div>;
}
