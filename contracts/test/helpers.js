const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const DAY = 86400;
const E = (x) => ethers.parseEther(String(x));
const P8 = (x) => ethers.parseUnits(Number(x).toFixed(8), 8);
const U6 = (x) => ethers.parseUnits(String(x), 6);
const units = (x, d) => ethers.parseUnits(Number(x).toFixed(Math.min(d, 8)), d);
const f = (x, d = 18) => Number(ethers.formatUnits(x, d));

let seed = 1337;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const reseed = (s) => { seed = s; };

/** Fresh mocks: stock with `dec` decimals, 6-decimal USDC, a feed at $price, five funded users. */
async function base({ dec = 8, price = 150 } = {}) {
  const [owner, a, b, c, d, e, treasury] = await ethers.getSigners();
  const Tok = await ethers.getContractFactory("MockERC20");
  const stock = await Tok.deploy("Coinbase NVDA", "NVDAc", dec);
  const usdc = await Tok.deploy("USD Coin", "USDC", 6);
  const feed = await (await ethers.getContractFactory("MockFeed")).deploy();
  await feed.push(P8(price), await time.latest());
  const users = [a, b, c, d, e];
  for (const u of users) {
    await stock.mint(u.address, units(1_000_000, dec));
    await usdc.mint(u.address, U6(10_000_000));
  }
  return { owner, users, a, b, c, d, e, treasury, stock, usdc, feed, dec, price };
}

async function trancheEnv(opts) {
  const env = await base(opts);
  const vault = await (await ethers.getContractFactory("StrataTranche")).deploy(env.stock, env.feed, "NVDAc", "", env.owner.address);
  for (const u of env.users) await env.stock.connect(u).approve(vault, ethers.MaxUint256);
  return { ...env, vault };
}

async function marketEnv(opts) {
  const env = await base(opts);
  const mkt = await (await ethers.getContractFactory("StrataMarket"))
    .deploy(env.stock, env.usdc, env.feed, env.treasury.address, env.owner.address, "Strata NVDA Note", "sNOTE");
  for (const u of env.users) {
    await env.stock.connect(u).approve(mkt, ethers.MaxUint256);
    await env.usdc.connect(u).approve(mkt, ethers.MaxUint256);
  }
  return { ...env, mkt };
}

/** Push a fresh price now (keeps maxAge checks happy). */
async function freshPrice(feed, price) { await feed.push(P8(price), await time.latest()); }

/** Jump past expiry and publish the settlement price; returns the round id. */
async function settleRound(feed, expiry, price) {
  await time.increaseTo(Number(expiry) + 60);
  await feed.push(P8(price), await time.latest());
  return (await feed.latestRoundData())[0];
}

function noteBoughtId(c, receipt) {
  for (const l of receipt.logs) { try { const ev = c.interface.parseLog(l); if (ev && ev.name === "NoteBought") return ev.args.noteId; } catch {} }
  return null;
}

module.exports = { DAY, E, P8, U6, units, f, rand, reseed, base, trancheEnv, marketEnv, freshPrice, settleRound, noteBoughtId, time, ethers };
