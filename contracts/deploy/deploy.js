// Strata deploy without Hardhat. Works on Termux/Android: only needs `ethers`.
//   NETWORK=baseSepolia PK=0x... TREASURY=0x... STOCKS=NVDAc,TSLAc node deploy/deploy.js
//   NETWORK=base        PK=0x... TREASURY=0x... STOCKS=NVDAc,TSLAc CAP_TOKENS=50 node deploy/deploy.js
// Optional: RPC=<url> (defaults to Base's public RPC), OWNER=0x... (hand over ownership after setup)
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const A = require("./artifacts.json");
const stocks = require("../scripts/stocks.json");

const RPCS = { base: "https://mainnet.base.org", baseSepolia: "https://sepolia.base.org", local: "http://127.0.0.1:8545" };
const MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SIGMA = { NVDAc: .50, GOOGLc: .32, METAc: .40, SPCXc: .60, TSLAc: .65, AMZNc: .33, AAPLc: .27,
  MSTRc: .85, SNDKc: .70, ANTc: .55, MSFTc: .26, CRCLc: .80, INTCc: .55 };
const E = (x) => ethers.parseEther(String(x));

async function main() {
  const net = process.env.NETWORK || "baseSepolia";
  if (!process.env.PK) throw new Error("Set PK to your deploy wallet's private key");
  const provider = new ethers.JsonRpcProvider(process.env.RPC || RPCS[net], undefined, { cacheTimeout: -1 }); // fresh nonces between back-to-back txs
  const me = new ethers.NonceManager(new ethers.Wallet(process.env.PK, provider));
  const addr = await me.getAddress();
  const chainId = (await provider.getNetwork()).chainId;
  if (net === "base" && chainId !== 8453n) throw new Error(`RPC is chain ${chainId}, expected Base (8453)`);
  const want = (process.env.STOCKS || "NVDAc,TSLAc").split(",");
  const treasury = process.env.TREASURY || addr;
  const owner = process.env.OWNER;
  const cap = ethers.parseUnits(process.env.CAP_TOKENS || "200", 8);
  const test = net !== "base";
  const bal = await provider.getBalance(addr);
  console.log(`Network ${net} (chain ${chainId})\nDeployer ${addr}, balance ${ethers.formatEther(bal)} ETH\nFees go to ${treasury}\n`);
  if (bal === 0n) throw new Error("Deploy wallet has no ETH on this network");

  const deploy = async (name, ...args) => {
    const c = await new ethers.ContractFactory(A[name].abi, A[name].bytecode, me).deploy(...args);
    await c.waitForDeployment();
    return c;
  };
  const send = async (p) => (await p).wait();

  let usdc = MAINNET_USDC;
  if (test) usdc = await (await deploy("MockERC20", "Test USDC", "USDC", 6)).getAddress();

  const out = {};
  for (const sym of want) {
    const s = stocks.find((x) => x.symbol === sym);
    if (!s) throw new Error(`Unknown stock ${sym}. Options: ${stocks.map((x) => x.symbol).join(", ")}`);
    let stock = s.address, feed = s.feed;
    if (test) {
      const tok = await deploy("MockERC20", s.name, sym, 8);
      const f = await deploy("MockFeed");
      await send(f.push(ethers.parseUnits(Number(s.nav).toFixed(8), 8), Math.floor(Date.now() / 1000)));
      stock = await tok.getAddress(); feed = await f.getAddress();
    }
    process.stdout.write(`${sym}: deploying tranche... `);
    const tr = await deploy("StrataTranche", stock, feed, sym, "", addr);
    process.stdout.write("market... ");
    const mk = await deploy("StrataMarket", stock, usdc, feed, treasury, addr, `Strata ${sym} Note`, `sNOTE-${sym}`);
    process.stdout.write("configuring... ");
    await send(tr.setParams(E(0.75), E(0.05), E(0.075), 7 * 86400, 26 * 3600, cap));
    await send(mk.setPricing(E(SIGMA[sym] ?? 0.5), E(0.6), E(0.05), E(0.045), E(1.05)));
    await send(mk.setLimits(7 * 86400, 26 * 3600, 86400, E(0.9), E(0.99), E(1.5), E(5), cap));
    if (owner) { await send(tr.transferOwnership(owner)); await send(mk.transferOwnership(owner)); }
    out[sym] = { stock, feed, usdc, tranche: await tr.getAddress(), market: await mk.getAddress() };
    console.log("done");
  }
  const file = path.join(__dirname, "..", `deployments.${net}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  console.log(`\nSaved ${path.basename(file)}. Owner: ${owner || addr}`);
  console.log(`\nVITE_DEPLOYMENTS='${JSON.stringify(out)}'`);
}
main().catch((e) => { console.error("\nDeploy failed:", e.shortMessage || e.message); process.exit(1); });
