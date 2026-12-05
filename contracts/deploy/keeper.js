// Strata keeper without Hardhat: settle expired epochs with the first Chainlink round
// after expiry, process notes, start the next epoch. Anyone can run it, any time.
//   NETWORK=base PK=0x... node deploy/keeper.js
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const A = require("./artifacts.json");

const RPCS = { base: "https://mainnet.base.org", baseSepolia: "https://sepolia.base.org", local: "http://127.0.0.1:8545" };
const feedAbi = [
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)",
];

async function firstRoundAfter(feed, expiry) {
  let [id, , , upd] = await feed.latestRoundData();
  if (upd < expiry) return null;
  while ((id & 0xffffffffffffffffn) > 1n) {
    const [, , , prevUpd] = await feed.getRoundData(id - 1n);
    if (prevUpd < expiry) return id;
    id -= 1n;
  }
  return id;
}

async function tick(name, c, feed, isMarket, provider) {
  const cur = await c.currentEpoch();
  if (cur > 0n) {
    const e = cur - 1n;
    const ep = await c.epochs(e);
    const now = BigInt((await provider.getBlock("latest")).timestamp);
    if (!ep.settled && now >= ep.expiry) {
      const rid = await firstRoundAfter(feed, ep.expiry);
      if (!rid) return console.log(`${name}: expired, waiting for the first price after expiry`);
      await (await c.settle(e, rid)).wait();
      console.log(`${name}: settled week ${e + 1n}`);
    }
    if (isMarket) {
      const ep2 = await c.epochs(e);
      if (ep2.settled && !ep2.finalized) { await (await c.processNotes(e, 200)).wait(); console.log(`${name}: processed notes`); }
    }
  }
  try {
    await c.startEpoch.staticCall(); // simulate first so nothing is sent when it would revert
    await (await c.startEpoch()).wait(); console.log(`${name}: started week ${cur + 1n}`);
  } catch (err) {
    let why = err.shortMessage || "not ready";
    try { why = c.interface.parseError(err.data).name; } catch {}
    const plain = { Empty: "no deposits yet", EpochLive: "current week still running", NotFinalized: "notes not processed" };
    console.log(`${name}: nothing to start (${plain[why] || why})`);
  }
}

async function main() {
  const net = process.env.NETWORK || "base";
  const provider = new ethers.JsonRpcProvider(process.env.RPC || RPCS[net], undefined, { cacheTimeout: -1 }); // fresh nonces between back-to-back txs
  const me = new ethers.Wallet(process.env.PK, provider); // plain wallet: a failed simulation must not burn a nonce
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", `deployments.${net}.json`)));
  for (const [sym, d] of Object.entries(dep)) {
    const feed = new ethers.Contract(d.feed, feedAbi, provider);
    await tick(`${sym} tranche`, new ethers.Contract(d.tranche, A.StrataTranche.abi, me), feed, false, provider);
    await tick(`${sym} market`, new ethers.Contract(d.market, A.StrataMarket.abi, me), feed, true, provider);
  }
}
main().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
