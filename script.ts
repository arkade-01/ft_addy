/**
 * Fetch live Base ETH balances for every address in a CSV and rank them.
 *
 *   npm init -y && npm i viem
 *   npx tsx fetch-balances.ts addresses.csv
 *
 * Optional: BASE_RPC_URL=... (defaults to the public Base endpoint, fine for ~1k addrs)
 */

//https://base-mainnet.g.alchemy.com/v2/aleYeT5BI1MFFXJw37SiYu_FdeYMaMqb

import { createPublicClient, http, formatEther, getAddress } from "viem";
import { base } from "viem/chains";
import { readFileSync, writeFileSync } from "node:fs";
import dotenv from "dotenv";
dotenv.config();

const RPC_URL = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const INPUT = process.argv[2] ?? "friendtech_addresses.csv";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const abi = [
  {
    name: "getEthBalance",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "addr", type: "address" }],
    outputs: [{ name: "balance", type: "uint256" }],
  },
] as const;

const client = createPublicClient({ chain: base, transport: http(RPC_URL) });

function loadAddresses(path: string): `0x${string}`[] {
  const raw = readFileSync(path, "utf8");
  const seen = new Set<string>();
  const out: `0x${string}`[] = [];
  for (const m of raw.match(/0x[0-9a-fA-F]{40}/g) ?? []) {
    try {
      const a = getAddress(m); // validates + checksums
      if (!seen.has(a)) {
        seen.add(a);
        out.push(a);
      }
    } catch {
      /* skip non-addresses */
    }
  }
  return out;
}

async function main() {
  const addresses = loadAddresses(INPUT);
  console.log(`loaded ${addresses.length} addresses from ${INPUT}`);

  const results: { address: string; wei: bigint }[] = [];

  for (let i = 0; i < addresses.length; i += 1000) {
    const chunk = addresses.slice(i, i + 1000);
    const res = await client.multicall({
      allowFailure: true,
      contracts: chunk.map((addr) => ({
        address: MULTICALL3,
        abi,
        functionName: "getEthBalance",
        args: [addr],
      })),
    });
    res.forEach((r, j) => {
      if (r.status === "success") {
        results.push({ address: chunk[j], wei: r.result as bigint });
      }
    });
  }

  results.sort((a, b) => (a.wei < b.wei ? 1 : a.wei > b.wei ? -1 : 0));

  const lines = ["address,balance_eth,balance_wei"];
  for (const r of results) {
    lines.push(`${r.address},${formatEther(r.wei)},${r.wei}`);
  }
  writeFileSync("ranked-balances.csv", lines.join("\n") + "\n");

  console.log("\nTop 20 by ETH balance:");
  for (const r of results.slice(0, 20)) {
    console.log(`  ${r.address}  ${formatEther(r.wei)} ETH`);
  }
  console.log(`\ndone -> ranked-balances.csv (${results.length} addresses)`);
}

main().catch(console.error);