const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const cases = require("./bs_cases.json");

const W = (x) => ethers.parseUnits(String(x), 18);
const U = (x) => ethers.parseUnits(String(x), 6);
const P8 = (x) => ethers.parseUnits(Number(x).toFixed(8), 8);
const f = (x, d = 18) => Number(ethers.formatUnits(x, d));
const DAY = 86400;

// deterministic PRNG so failures reproduce
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

describe("StrataBS (onchain Black-Scholes)", () => {
  it("matches scipy on 144 cases within 2e-6", async () => {
    const bs = await (await ethers.getContractFactory("BSHarness")).deploy();
    let worst = 0;
    for (const c of cases) {
      const got = f(await bs.call(W(c.k), W(c.s), c.d * DAY, W(c.r)));
      worst = Math.max(worst, Math.abs(got - c.c));
    }
    console.log(`      worst abs error vs scipy: ${worst.toExponential(2)}`);
    expect(worst).to.be.lt(2e-6);
  });
});

async function setup() {
  const [owner, a, b, c, d, treasury] = await ethers.getSigners();
  const Tok = await ethers.getContractFactory("MockERC20");
  const stock = await Tok.deploy("Coinbase NVDA", "NVDA", 18);
  const usdc = await Tok.deploy("USD Coin", "USDC", 6);
  const feed = await (await ethers.getContractFactory("MockFeed")).deploy();
  await feed.push(P8(180), await time.latest());
  for (const s of [a, b, c, d]) {
    await stock.mint(s.address, W(10_000));
    await usdc.mint(s.address, U(1_000_000));
  }
  return { owner, a, b, c, d, treasury, stock, usdc, feed };
}

describe("StrataTranche", () => {
  let env, vault;
  beforeEach(async () => {
    env = await setup();
    vault = await (await ethers.getContractFactory("StrataTranche"))
      .deploy(env.stock, env.feed, "NVDA", "", env.owner.address);
    for (const s of [env.a, env.b, env.c, env.d]) await env.stock.connect(s).approve(vault, ethers.MaxUint256);
  });

  it("rejects senior share above 75%", async () => {
    await vault.connect(env.b).deposit(false, W(100));
    await vault.connect(env.a).deposit(true, W(300));
    await expect(vault.connect(env.a).deposit(true, W(1))).to.be.revertedWithCustomError(vault, "TooMuchSenior");
  });

  it("conserves tokens and matches the waterfall across 40 random epochs", async () => {
    let price = 180;
    for (let i = 0; i < 40; i++) {
      const S = 100 + Math.floor(rand() * 2000), J = 100 + Math.floor(rand() * 2000);
      const sAmt = W(Math.min(S, 3 * J)), jAmt = W(J);
      await vault.connect(env.b).deposit(false, jAmt);
      await vault.connect(env.a).deposit(true, sAmt);
      await env.feed.push(P8(price), await time.latest());
      await vault.startEpoch();
      const e = (await vault.currentEpoch()) - 1n;
      const ep = await vault.epochs(e);
      await time.increaseTo(Number(ep.expiry) + 60);
      const move = 0.3 + rand() * 1.4; // -70% .. +70%
      const pT = price * move;
      await env.feed.push(P8(pT), await time.latest());
      const rid = await env.feed.latestRoundData();
      await vault.settle(e, rid[0]);

      const s0 = await env.stock.balanceOf(env.a), j0 = await env.stock.balanceOf(env.b);
      await vault.connect(env.a).redeem(e, true, sAmt);
      await vault.connect(env.b).redeem(e, false, jAmt);
      const sOut = (await env.stock.balanceOf(env.a)) - s0, jOut = (await env.stock.balanceOf(env.b)) - j0;
      // conservation (rounding dust only)
      expect(sAmt + jAmt - sOut - jOut).to.be.lte(2n);
      // waterfall vs JS model
      const sv = f(sAmt), jv = f(jAmt), c = f(ep.coupon), tau = Number(ep.expiry - ep.start) / (365 * DAY);
      const claim = sv * (f(ep.p0) / f((await vault.epochs(e)).pT)) * (1 + c * tau);
      expect(f(sOut)).to.be.closeTo(Math.min(claim, sv + jv), 1e-6 * (sv + jv));
      price = pT < 20 ? 180 : pT;
    }
  });

  it("only accepts the first Chainlink round after expiry", async () => {
    await vault.connect(env.b).deposit(false, W(100));
    await vault.connect(env.a).deposit(true, W(100));
    await vault.startEpoch();
    const ep = await vault.epochs(0);
    const before = await env.feed.push.staticCall(P8(170), Number(ep.expiry) - 10);
    await env.feed.push(P8(170), Number(ep.expiry) - 10);
    await time.increaseTo(Number(ep.expiry) + 10);
    const first = await env.feed.push.staticCall(P8(150), Number(ep.expiry) + 5);
    await env.feed.push(P8(150), Number(ep.expiry) + 5);
    const later = await env.feed.push.staticCall(P8(220), Number(ep.expiry) + 6);
    await env.feed.push(P8(220), Number(ep.expiry) + 6);
    await expect(vault.settle(0, before)).to.be.reverted;   // published before expiry
    await expect(vault.settle(0, later)).to.be.reverted;    // cherry-picked later round
    await vault.settle(0, first);
    expect(f((await vault.epochs(0)).pT)).to.equal(150);
  });
});

describe("StrataMarket (Protected Note + Autocall Yield)", () => {
  let env, mkt;
  beforeEach(async () => {
    env = await setup();
    mkt = await (await ethers.getContractFactory("StrataMarket"))
      .deploy(env.stock, env.usdc, env.feed, env.treasury.address, env.owner.address, "Strata NVDA Note", "sNOTE-NVDA");
    for (const s of [env.a, env.b, env.c, env.d]) {
      await env.stock.connect(s).approve(mkt, ethers.MaxUint256);
      await env.usdc.connect(s).approve(mkt, ethers.MaxUint256);
    }
  });

  async function runEpoch(movePct, buys) {
    await mkt.connect(env.a).depositWriter(W(5000));
    await mkt.connect(env.b).depositWriter(W(3000));
    await env.feed.push(P8(180), await time.latest());
    await mkt.startEpoch();
    const e = (await mkt.currentEpoch()) - 1n;
    const ids = [];
    for (const [who, usdcIn, floor, strike] of buys) {
      const tx = await mkt.connect(who).buyNote(U(usdcIn), W(floor), W(strike), 0);
      const ev = (await tx.wait()).logs.map((l) => { try { return mkt.interface.parseLog(l); } catch { return null; } })
        .find((x) => x && x.name === "NoteBought");
      ids.push([who, ev.args.noteId, U(usdcIn), W(floor)]);
    }
    const ep = await mkt.epochs(e);
    await time.increaseTo(Number(ep.expiry) + 60);
    await env.feed.push(P8(180 * (1 + movePct)), await time.latest());
    await mkt.settle(e, (await env.feed.latestRoundData())[0]);
    await mkt.processNotes(e, 100);
    return { e, ids };
  }

  it("quote matches the Python model (95% floor, +5% strike)", async () => {
    await mkt.connect(env.a).depositWriter(W(8000));
    await mkt.startEpoch();
    const q = await mkt.quote(U(1000), W(0.95), W(1.05));
    console.log(`      sigma ${f(q.sigma).toFixed(4)}  call ${f(q.callPrice).toFixed(5)}  participation ${f(q.participation).toFixed(3)}`);
    expect(f(q.callPrice)).to.be.closeTo(0.010272, 2e-5);           // scipy: bs_call(1.05, 0.50, 7d)
    expect(f(q.participation)).to.be.closeTo(0.05 / f(q.callPrice), 1e-9);
  });

  for (const move of [-0.4, -0.05, 0, 0.03, 0.08, 0.25, 0.6]) {
    it(`conserves USDC and stock, holds every floor (stock ${move >= 0 ? "+" : ""}${move * 100}%)`, async () => {
      const usdc0 = await env.usdc.balanceOf(mkt), stock0 = await env.stock.balanceOf(mkt);
      const { e, ids } = await runEpoch(move, [
        [env.c, 1000, 0.95, 1.0], [env.c, 2500, 0.97, 1.05], [env.d, 4000, 0.99, 1.0], [env.d, 1500, 0.9, 1.1],
      ]);
      for (const [who, id, dep, floor] of ids) {
        const u0 = await env.usdc.balanceOf(who);
        await mkt.connect(who).claimNote(id);
        const got = (await env.usdc.balanceOf(who)) - u0;
        expect(got).to.be.gte((dep * floor) / W(1) - 1n); // floor always paid
      }
      await mkt.connect(env.a).claimWriter(e, false);
      await mkt.connect(env.b).claimWriter(e, false);
      // everything paid out except rounding dust
      expect((await env.usdc.balanceOf(mkt)) - usdc0).to.be.lte(5n);
      expect((await env.stock.balanceOf(mkt)) - stock0).to.be.lte(5n);
    });
  }

  it("autocall stops rolling; below barrier it rolls", async () => {
    let { e } = await runEpoch(0.06, [[env.c, 1000, 0.95, 1.05]]);
    expect(await mkt.isAutocalled(e)).to.equal(true);
    await expect(mkt.connect(env.a).claimWriter(e, true)).to.be.revertedWithCustomError(mkt, "Autocalled");
    await mkt.connect(env.a).claimWriter(e, false);
    await mkt.connect(env.b).claimWriter(e, false);
    ({ e } = await runEpoch(0.01, [[env.c, 1000, 0.95, 1.05]]));
    await mkt.connect(env.a).claimWriter(e, true);
    expect(await mkt.writerDeposit(e + 1n, env.a.address)).to.be.gt(0);
  });

  it("refuses to sell calls it cannot cover", async () => {
    await mkt.connect(env.a).depositWriter(W(1));
    await mkt.startEpoch();
    await expect(mkt.connect(env.c).buyNote(U(100000), W(0.9), W(1.0), 0))
      .to.be.revertedWithCustomError(mkt, "NotEnoughCollateral");
  });

  it("claiming a note before processNotes cannot drain writers", async () => {
    await mkt.connect(env.a).depositWriter(W(5000));
    await mkt.startEpoch();
    await mkt.connect(env.c).buyNote(U(5000), W(0.95), W(1.0), 0);
    const ep = await mkt.epochs(0);
    await time.increaseTo(Number(ep.expiry) + 60);
    await env.feed.push(P8(250), await time.latest());
    await mkt.settle(0, (await env.feed.latestRoundData())[0]);
    expect(await mkt.notesOf(env.c.address)).to.deep.equal([1n]);
    await mkt.connect(env.c).claimNote(1);      // note claims first
    expect(await mkt.notesOf(env.c.address)).to.deep.equal([]);
    await mkt.processNotes(0, 100);             // still counts the claimed note
    await mkt.connect(env.a).claimWriter(0, false);
    expect(await env.stock.balanceOf(mkt)).to.be.lte(2n);
  });
});
