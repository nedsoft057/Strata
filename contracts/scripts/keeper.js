// Keeper: settle expired epochs with the first Chainlink round after expiry,
// process notes, then start the next epoch. Safe to run every hour; anyone can run it.
//   PK=0x... npx hardhat run scripts/keeper.js --network base
const fs = require("fs");
const { ethers, network } = require("hardhat");

const feedAbi = [
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)",
];

async function firstRoundAfter(feed, expiry) {
  let [id, , , upd] = await feed.latestRoundData();
  if (upd < expiry) return null;                  // nothing published since expiry yet
  while ((id & 0xffffffffffffffffn) > 1n) {
    const [, , , prevUpd] = await feed.getRoundData(id - 1n);
    if (prevUpd < expiry) return id;
    id -= 1n;
  }
  return id;
}

async function tick(name, c, feed, isMarket) {
  const cur = await c.currentEpoch();
  if (cur > 0n) {
    const e = cur - 1n;
    const ep = await c.epochs(e);
    const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
    if (!ep.settled && now >= ep.expiry) {
      const rid = await firstRoundAfter(feed, ep.expiry);
      if (!rid) return console.log(`${name}: expired, waiting for the first round after expiry`);
      await (await c.settle(e, rid)).wait();
      console.log(`${name}: settled epoch ${e} with round ${rid}`);
    }
    if (isMarket) {
      const ep2 = await c.epochs(e);
      if (ep2.settled && !ep2.finalized) { await (await c.processNotes(e, 200)).wait(); console.log(`${name}: processed notes`); }
    }
  }
  try { await (await c.startEpoch()).wait(); console.log(`${name}: started epoch ${cur}`); }
  catch (err) { console.log(`${name}: no new epoch (${err.shortMessage || err.reason || "not ready"})`); }
}

async function main() {
  const dep = JSON.parse(fs.readFileSync(`deployments.${network.name}.json`));
  for (const [sym, d] of Object.entries(dep)) {
    const feed = new ethers.Contract(d.feed, feedAbi, ethers.provider);
    await tick(`${sym} tranche`, await ethers.getContractAt("StrataTranche", d.tranche), feed, false);
    await tick(`${sym} market`, await ethers.getContractAt("StrataMarket", d.market), feed, true);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
