// Deploy Strata vaults for a list of stocks.
//   Mainnet:  STOCKS=NVDAc,TSLAc,AAPLc PK=0x... npx hardhat run scripts/deploy.js --network base
//   Sepolia:  same with --network baseSepolia (deploys mock stocks + mock feeds at live mainnet prices)
// Optional:
//   TREASURY=0x...  where protocol fees go (e.g. a cold AirGap address). Defaults to the deployer.
//   OWNER=0x...     hand ownership to this address after setup. Leave unset to keep the deployer as owner.
const fs = require("fs");
const { ethers, network } = require("hardhat");
const stocks = require("./stocks.json");

const MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CAP_TOKENS = process.env.CAP_TOKENS || "200"; // per-epoch cap during the competition
// Base implied vol per stock (from ~30d realized vol). Update weekly with setPricing.
const SIGMA = { NVDAc: .50, GOOGLc: .32, METAc: .40, SPCXc: .60, TSLAc: .65, AMZNc: .33, AAPLc: .27,
  MSTRc: .85, SNDKc: .70, ANTc: .55, MSFTc: .26, CRCLc: .80, INTCc: .55 };

async function main() {
  const [me] = await ethers.getSigners();
  const want = (process.env.STOCKS || "NVDAc,TSLAc,AAPLc,GOOGLc,METAc").split(",");
  const test = network.name !== "base";
  const treasury = process.env.TREASURY || me.address;
  const owner = process.env.OWNER;
  console.log(`Deploying ${want.join(", ")} on ${network.name} from ${me.address}`);

  let usdc = MAINNET_USDC;
  if (test) {
    const m = await (await ethers.getContractFactory("MockERC20")).deploy("Test USDC", "USDC", 6);
    usdc = await m.getAddress();
  }
  const out = {};
  for (const sym of want) {
    const s = stocks.find((x) => x.symbol === sym);
    if (!s) throw new Error(`unknown stock ${sym}`);
    let stock = s.address, feed = s.feed;
    if (test) {
      const tok = await (await ethers.getContractFactory("MockERC20")).deploy(s.name, sym, 8);
      const f = await (await ethers.getContractFactory("MockFeed")).deploy();
      await (await f.push(ethers.parseUnits(Number(s.nav).toFixed(8), 8), Math.floor(Date.now() / 1000))).wait();
      stock = await tok.getAddress(); feed = await f.getAddress();
    }
    const tr = await (await ethers.getContractFactory("StrataTranche"))
      .deploy(stock, feed, sym, "", me.address);
    const mk = await (await ethers.getContractFactory("StrataMarket"))
      .deploy(stock, usdc, feed, treasury, me.address, `Strata ${sym} Note`, `sNOTE-${sym}`);
    await tr.waitForDeployment(); await mk.waitForDeployment();
    const cap = ethers.parseUnits(CAP_TOKENS, 8);
    await (await tr.setParams(ethers.parseEther("0.75"), ethers.parseEther("0.05"), ethers.parseEther("0.075"), 7 * 86400, 26 * 3600, cap)).wait();
    await (await mk.setPricing(ethers.parseEther(String(SIGMA[sym] ?? 0.5)), ethers.parseEther("0.6"),
      ethers.parseEther("0.05"), ethers.parseEther("0.045"), ethers.parseEther("1.05"))).wait();
    await (await mk.setLimits(7 * 86400, 26 * 3600, 86400, ethers.parseEther("0.9"), ethers.parseEther("0.99"), ethers.parseEther("1.5"), ethers.parseEther("5"), cap)).wait();
    if (owner) {
      await (await tr.transferOwnership(owner)).wait();
      await (await mk.transferOwnership(owner)).wait();
    }
    out[sym] = { stock, feed, usdc, tranche: await tr.getAddress(), market: await mk.getAddress() };
    console.log(sym, out[sym]);
  }
  fs.writeFileSync(`deployments.${network.name}.json`, JSON.stringify(out, null, 1));
  console.log(`\nFees go to ${treasury}. Owner: ${owner || me.address}`);
  console.log(`\nVITE_DEPLOYMENTS='${JSON.stringify(out)}'`);
}
main().catch((e) => { console.error(e); process.exit(1); });
