const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { E, U6, DAY, units, f, marketEnv, freshPrice, settleRound, noteBoughtId, time, ethers } = require("./helpers");

describe("StrataMarket: behaviour", function () {
  const fixture = () => marketEnv({ dec: 8, price: 150 });
  const T = (x) => units(x, 8);

  async function live(env, writer = 500) {
    await env.mkt.connect(env.a).depositWriter(T(writer));
    await freshPrice(env.feed, 150);
    await env.mkt.startEpoch();
    return env.mkt.epochs(0);
  }
  async function buy(env, who, n = 1000, fl = 0.95, k = 1.05) {
    const r = await (await env.mkt.connect(who).buyNote(U6(n), E(fl), E(k), 0)).wait();
    return noteBoughtId(env.mkt, r);
  }
  async function settleAt(env, pT) {
    const ep = await env.mkt.epochs(0);
    await env.mkt.settle(0, await settleRound(env.feed, ep.expiry, pT));
    await env.mkt.processNotes(0, 100);
  }

  describe("pricing", () => {
    it("implied vol follows sigmaBase * (1 + 0.6 u^2)", async () => {
      const { mkt } = await loadFixture(fixture);
      for (const u of [0, 0.25, 0.5, 0.75, 1]) expect(f(await mkt.impliedVol(E(u)))).to.be.closeTo(0.5 * (1 + 0.6 * u * u), 1e-12);
    });
    it("a bigger note fills more of the pool and prices at higher vol", async () => {
      const env = await loadFixture(fixture); await live(env);
      const small = await env.mkt.quote(U6(100), E(0.95), E(1.05)), big = await env.mkt.quote(U6(8000), E(0.95), E(1.05));
      expect(big.sigma).to.be.gt(small.sigma);
      expect(big.participation).to.be.lte(small.participation);
    });
    it("participation is the premium budget over the call price", async () => {
      const env = await loadFixture(fixture); await live(env);
      const q = await env.mkt.quote(U6(1000), E(0.97), E(1.0));
      expect(f(q.participation)).to.be.closeTo(0.03 / f(q.callPrice), 1e-9);
    });
    it("participation is capped at 5x", async () => {
      const env = await loadFixture(fixture); await live(env, 5000);
      const q = await env.mkt.quote(U6(100), E(0.9), E(1.5));
      expect(f(q.participation)).to.equal(5);
    });
    it("the quote matches onchain Black-Scholes at the quoted vol", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      const bs = await (await ethers.getContractFactory("BSHarness")).deploy();
      const q = await env.mkt.quote(U6(1000), E(0.95), E(1.05));
      const tau = Number(ep.expiry) - (await time.latest());
      const ref = f(await bs.call(E(1.05), q.sigma, tau, E(0.045)));
      expect(f(q.callPrice)).to.be.closeTo(ref, 1e-5);
    });
    it("locks the note's strike from the price at purchase", async () => {
      const env = await loadFixture(fixture); await live(env);
      await freshPrice(env.feed, 160);
      const id = await buy(env, env.c, 1000, 0.95, 1.05);
      expect(f((await env.mkt.notes(id)).strike)).to.be.closeTo(168, 1e-9);
    });
    it("sends the 5% fee to the treasury at purchase", async () => {
      const env = await loadFixture(fixture); await live(env);
      await buy(env, env.c, 2000, 0.95);
      expect(f(await env.usdc.balanceOf(env.treasury), 6)).to.be.closeTo(2000 * 0.05 * 0.05, 1e-6);
    });
  });

  describe("rejected purchases", () => {
    it("no live week", async () => {
      const { mkt, c } = await loadFixture(fixture);
      await expect(mkt.connect(c).buyNote(U6(100), E(0.95), E(1.05), 0)).to.be.revertedWithCustomError(mkt, "NoLiveEpoch");
    });
    for (const [label, fl, k] of [["floor under 90%", 0.89, 1.05], ["floor over 99%", 0.995, 1.05], ["strike under spot", 0.95, 0.99], ["strike over +50%", 0.95, 1.51]]) {
      it(label, async () => {
        const env = await loadFixture(fixture); await live(env);
        await expect(env.mkt.connect(env.c).buyNote(U6(100), E(fl), E(k), 0)).to.be.revertedWithCustomError(env.mkt, "BadTerms");
      });
    }
    it("too close to expiry", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      await time.increaseTo(Number(ep.expiry) - DAY + 60); await freshPrice(env.feed, 150);
      await expect(env.mkt.connect(env.c).buyNote(U6(100), E(0.95), E(1.05), 0)).to.be.revertedWithCustomError(env.mkt, "TooLate");
    });
    it("pool too small to cover the call", async () => {
      const env = await loadFixture(fixture); await live(env, 1);
      await expect(env.mkt.connect(env.c).buyNote(U6(100000), E(0.9), E(1.0), 0)).to.be.revertedWithCustomError(env.mkt, "NotEnoughCollateral");
    });
    it("participation below the buyer's minimum", async () => {
      const env = await loadFixture(fixture); await live(env);
      await expect(env.mkt.connect(env.c).buyNote(U6(100), E(0.95), E(1.05), E(100))).to.be.revertedWithCustomError(env.mkt, "Slippage");
    });
    it("zero amount", async () => {
      const env = await loadFixture(fixture); await live(env);
      await expect(env.mkt.connect(env.c).buyNote(0, E(0.95), E(1.05), 0)).to.be.revertedWithCustomError(env.mkt, "Empty");
    });
    it("stale price", async () => {
      const env = await loadFixture(fixture); await live(env);
      await time.increase(27 * 3600);
      await expect(env.mkt.connect(env.c).buyNote(U6(100), E(0.95), E(1.05), 0)).to.be.reverted;
    });
    it("after the week has settled", async () => {
      const env = await loadFixture(fixture); await live(env); await settleAt(env, 150);
      await expect(env.mkt.connect(env.c).buyNote(U6(100), E(0.95), E(1.05), 0)).to.be.revertedWithCustomError(env.mkt, "NoLiveEpoch");
    });
  });

  describe("notes as NFTs", () => {
    it("notesOf lists every note a wallet owns", async () => {
      const env = await loadFixture(fixture); await live(env);
      const i1 = await buy(env, env.c), i2 = await buy(env, env.c, 500);
      expect(await env.mkt.notesOf(env.c.address)).to.deep.equal([i1, i2]);
    });
    it("a transferred note pays its new owner, not the old one", async () => {
      const env = await loadFixture(fixture); await live(env);
      const id = await buy(env, env.c);
      await env.mkt.connect(env.c).transferFrom(env.c.address, env.d.address, id);
      await settleAt(env, 170);
      await expect(env.mkt.connect(env.c).claimNote(id)).to.be.revertedWith("not owner");
      const before = await env.usdc.balanceOf(env.d);
      await env.mkt.connect(env.d).claimNote(id);
      expect(await env.usdc.balanceOf(env.d)).to.be.gt(before);
    });
    it("a note can only be claimed once", async () => {
      const env = await loadFixture(fixture); await live(env);
      const id = await buy(env, env.c); await settleAt(env, 150);
      await env.mkt.connect(env.c).claimNote(id);
      await expect(env.mkt.connect(env.c).claimNote(id)).to.be.reverted;
    });
    it("a note can't be claimed before settlement", async () => {
      const env = await loadFixture(fixture); await live(env);
      const id = await buy(env, env.c);
      await expect(env.mkt.connect(env.c).claimNote(id)).to.be.revertedWithCustomError(env.mkt, "NotSettled");
    });
  });

  describe("writers (autocall yield)", () => {
    it("can withdraw before the week starts", async () => {
      const { mkt, stock, a } = await loadFixture(fixture);
      await mkt.connect(a).depositWriter(T(50));
      const before = await stock.balanceOf(a);
      await mkt.connect(a).withdrawWriter(T(50));
      expect((await stock.balanceOf(a)) - before).to.equal(T(50));
    });
    it("rejects a zero deposit", async () => {
      const { mkt, a } = await loadFixture(fixture);
      await expect(mkt.connect(a).depositWriter(0)).to.be.revertedWithCustomError(mkt, "Empty");
    });
    it("enforces the writer cap", async () => {
      const { mkt, owner, a } = await loadFixture(fixture);
      await mkt.connect(owner).setLimits(7 * DAY, 26 * 3600, DAY, E(0.9), E(0.99), E(1.5), E(5), T(100));
      await mkt.connect(a).depositWriter(T(100));
      await expect(mkt.connect(a).depositWriter(T(1))).to.be.revertedWithCustomError(mkt, "CapReached");
    });
    it("can't claim until every note is counted", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      await buy(env, env.c);
      await env.mkt.settle(0, await settleRound(env.feed, ep.expiry, 170));
      await expect(env.mkt.connect(env.a).claimWriter(0, false)).to.be.revertedWithCustomError(env.mkt, "NotFinalized");
    });
    it("counts notes in batches and only finalizes after the last one", async () => {
      const env = await loadFixture(fixture); const ep = await live(env, 2000);
      for (let i = 0; i < 7; i++) await buy(env, env.c, 300, 0.95, 1.0);
      await env.mkt.settle(0, await settleRound(env.feed, ep.expiry, 175));
      await env.mkt.processNotes(0, 3); expect((await env.mkt.epochs(0)).finalized).to.equal(false);
      await env.mkt.processNotes(0, 3); expect((await env.mkt.epochs(0)).finalized).to.equal(false);
      await env.mkt.processNotes(0, 3); expect((await env.mkt.epochs(0)).finalized).to.equal(true);
      let sum = 0n; for (const id of await env.mkt.notesOf(env.c.address)) sum += (await env.mkt.notePayout(id)).tokensOut;
      expect((await env.mkt.epochs(0)).paidTokens).to.equal(sum);
    });
    it("splits stock and premium pro rata between writers", async () => {
      const env = await loadFixture(fixture);
      await env.mkt.connect(env.a).depositWriter(T(300)); await env.mkt.connect(env.b).depositWriter(T(100));
      await freshPrice(env.feed, 150); await env.mkt.startEpoch();
      await buy(env, env.c, 3000, 0.95, 1.0); await settleAt(env, 160);
      const take = async (u) => { const s = await env.stock.balanceOf(u), x = await env.usdc.balanceOf(u); await env.mkt.connect(u).claimWriter(0, false); return [f((await env.stock.balanceOf(u)) - s, 8), f((await env.usdc.balanceOf(u)) - x, 6)]; };
      const [sa, ua] = await take(env.a), [sb, ub] = await take(env.b);
      expect(sa / sb).to.be.closeTo(3, 1e-6); expect(ua / ub).to.be.closeTo(3, 1e-5);
    });
    it("can't claim twice", async () => {
      const env = await loadFixture(fixture); await live(env); await settleAt(env, 150);
      await env.mkt.connect(env.a).claimWriter(0, false);
      await expect(env.mkt.connect(env.a).claimWriter(0, false)).to.be.revertedWithCustomError(env.mkt, "Empty");
    });
  });

  describe("autocall", () => {
    it("calls exactly at the barrier (+5%)", async () => {
      const env = await loadFixture(fixture); await live(env); await settleAt(env, 157.5);
      expect(await env.mkt.isAutocalled(0)).to.equal(true);
    });
    it("does not call just below the barrier", async () => {
      const env = await loadFixture(fixture); await live(env); await settleAt(env, 157.49);
      expect(await env.mkt.isAutocalled(0)).to.equal(false);
    });
    it("rolling moves the stock into next week and pays premium now", async () => {
      const env = await loadFixture(fixture); await live(env);
      await buy(env, env.c); await settleAt(env, 151);
      const u0 = await env.usdc.balanceOf(env.a);
      await env.mkt.connect(env.a).claimWriter(0, true);
      expect(await env.mkt.writerDeposit(1, env.a.address)).to.be.gt(0);
      expect(await env.usdc.balanceOf(env.a)).to.be.gt(u0);
    });
    it("an autocalled position can't roll", async () => {
      const env = await loadFixture(fixture); await live(env); await settleAt(env, 165);
      await expect(env.mkt.connect(env.a).claimWriter(0, true)).to.be.revertedWithCustomError(env.mkt, "Autocalled");
    });
  });

  describe("lifecycle", () => {
    it("can't start without writers", async () => {
      const { mkt, feed } = await loadFixture(fixture); await freshPrice(feed, 150);
      await expect(mkt.startEpoch()).to.be.revertedWithCustomError(mkt, "Empty");
    });
    it("can't start the next week before notes are counted", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      await env.mkt.connect(env.b).depositWriter(T(10));
      await env.mkt.settle(0, await settleRound(env.feed, ep.expiry, 150));
      await expect(env.mkt.startEpoch()).to.be.revertedWithCustomError(env.mkt, "EpochLive");
    });
    it("can't settle before expiry", async () => {
      const env = await loadFixture(fixture); await live(env);
      await expect(env.mkt.settle(0, (await env.feed.latestRoundData())[0])).to.be.revertedWithCustomError(env.mkt, "NotExpired");
    });
    it("can't settle twice", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      const rid = await settleRound(env.feed, ep.expiry, 150);
      await env.mkt.settle(0, rid);
      await expect(env.mkt.settle(0, rid)).to.be.revertedWithCustomError(env.mkt, "NotSettled");
    });
    it("emergency unwind pays notes their floor and returns writers' stock", async () => {
      const env = await loadFixture(fixture); const ep = await live(env);
      const id = await buy(env, env.c, 1000, 0.95, 1.05);
      await time.increaseTo(Number(ep.expiry) + 15 * DAY);
      await env.mkt.emergencyUnwind(0); await env.mkt.processNotes(0, 10);
      const p = await env.mkt.notePayout(id);
      expect(f(p.usdcOut, 6)).to.equal(950); expect(p.tokensOut).to.equal(0);
    });
  });

  describe("admin", () => {
    it("only the owner sets pricing", async () => {
      const { mkt, a } = await loadFixture(fixture);
      await expect(mkt.connect(a).setPricing(E(0.5), E(0.6), E(0.05), E(0.045), E(1.05))).to.be.revertedWithCustomError(mkt, "OwnableUnauthorizedAccount");
    });
    for (const [label, args] of [["vol under 5%", [0.04, 0.6, 0.05, 0.045, 1.05]], ["fee over 20%", [0.5, 0.6, 0.21, 0.045, 1.05]], ["barrier under 100%", [0.5, 0.6, 0.05, 0.045, 0.99]]]) {
      it(`rejects ${label}`, async () => {
        const { mkt, owner } = await loadFixture(fixture);
        await expect(mkt.connect(owner).setPricing(...args.map((x) => E(x)))).to.be.revertedWith("bad pricing");
      });
    }
    it("rejects a floor range that is upside down", async () => {
      const { mkt, owner } = await loadFixture(fixture);
      await expect(mkt.connect(owner).setLimits(7 * DAY, 26 * 3600, DAY, E(0.99), E(0.9), E(1.5), E(5), T(1))).to.be.revertedWith("bad limits");
    });
    it("only the owner moves the treasury", async () => {
      const { mkt, owner, a, b } = await loadFixture(fixture);
      await expect(mkt.connect(a).setTreasury(a.address)).to.be.revertedWithCustomError(mkt, "OwnableUnauthorizedAccount");
      await mkt.connect(owner).setTreasury(b.address);
      expect(await mkt.treasury()).to.equal(b.address);
    });
  });

  describe("token decimals", () => {
    for (const dec of [6, 18]) {
      it(`a full week conserves value with a ${dec}-decimal stock`, async () => {
        const env = await marketEnv({ dec, price: 150 });
        await env.mkt.connect(env.a).depositWriter(units(500, dec));
        await freshPrice(env.feed, 150); await env.mkt.startEpoch();
        const id = noteBoughtId(env.mkt, await (await env.mkt.connect(env.c).buyNote(U6(1000), E(0.95), E(1.0), 0)).wait());
        const ep = await env.mkt.epochs(0);
        await env.mkt.settle(0, await settleRound(env.feed, ep.expiry, 180)); await env.mkt.processNotes(0, 10);
        await env.mkt.connect(env.c).claimNote(id); await env.mkt.connect(env.a).claimWriter(0, false);
        expect(await env.stock.balanceOf(env.mkt)).to.be.lte(2n);
        expect(await env.usdc.balanceOf(env.mkt)).to.be.lte(2n);
      });
    }
  });
});
