const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { E, DAY, units, f, trancheEnv, freshPrice, settleRound, time, ethers } = require("./helpers");

describe("StrataTranche: behaviour", function () {
  const fixture = () => trancheEnv({ dec: 8, price: 150 });
  const U = (x) => units(x, 8);

  async function started(env, S = 60, J = 40) {
    await env.vault.connect(env.b).deposit(false, U(J));
    await env.vault.connect(env.a).deposit(true, U(S));
    await freshPrice(env.feed, 150);
    await env.vault.startEpoch();
    return env.vault.epochs(0);
  }

  describe("deposits", () => {
    it("mints senior receipts 1:1 (id = epoch*2)", async () => {
      const { vault, a, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(10)); await vault.connect(a).deposit(true, U(5));
      expect(await vault.balanceOf(a.address, 0)).to.equal(U(5));
      expect(await vault.balanceOf(b.address, 1)).to.equal(U(10));
    });
    it("rejects a zero deposit", async () => {
      const { vault, a } = await loadFixture(fixture);
      await expect(vault.connect(a).deposit(true, 0)).to.be.revertedWithCustomError(vault, "Empty");
    });
    it("rejects senior above 75% of the vault", async () => {
      const { vault, a, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(25));
      await vault.connect(a).deposit(true, U(75));
      await expect(vault.connect(a).deposit(true, U(1))).to.be.revertedWithCustomError(vault, "TooMuchSenior");
    });
    it("rejects senior with no junior at all", async () => {
      const { vault, a } = await loadFixture(fixture);
      await expect(vault.connect(a).deposit(true, U(1))).to.be.revertedWithCustomError(vault, "TooMuchSenior");
    });
    it("enforces the epoch cap", async () => {
      const { vault, owner, b } = await loadFixture(fixture);
      await vault.connect(owner).setParams(E(0.75), E(0.05), E(0.075), 7 * DAY, 26 * 3600, U(100));
      await vault.connect(b).deposit(false, U(100));
      await expect(vault.connect(b).deposit(false, U(1))).to.be.revertedWithCustomError(vault, "CapReached");
    });
    it("pulls exactly the deposited tokens", async () => {
      const { vault, stock, b } = await loadFixture(fixture);
      const before = await stock.balanceOf(b);
      await vault.connect(b).deposit(false, U(12.5));
      expect(before - (await stock.balanceOf(b))).to.equal(U(12.5));
    });
  });

  describe("withdrawals before the start", () => {
    it("returns senior tokens and burns receipts", async () => {
      const { vault, stock, a, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(40)); await vault.connect(a).deposit(true, U(30));
      const before = await stock.balanceOf(a);
      await vault.connect(a).withdraw(true, U(30));
      expect((await stock.balanceOf(a)) - before).to.equal(U(30));
      expect(await vault.balanceOf(a.address, 0)).to.equal(0);
    });
    it("blocks a junior withdrawal that would push senior over 75%", async () => {
      const { vault, a, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(30)); await vault.connect(a).deposit(true, U(75));
      await expect(vault.connect(b).withdraw(false, U(10))).to.be.revertedWithCustomError(vault, "TooMuchSenior");
    });
    it("can't withdraw more than you hold", async () => {
      const { vault, a, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(30));
      await expect(vault.connect(a).withdraw(false, U(1))).to.be.reverted;
    });
  });

  describe("starting a week", () => {
    it("needs both sides", async () => {
      const { vault, feed, b } = await loadFixture(fixture);
      await vault.connect(b).deposit(false, U(30)); await freshPrice(feed, 150);
      await expect(vault.startEpoch()).to.be.revertedWithCustomError(vault, "Empty");
    });
    it("refuses a stale price", async () => {
      const env = await loadFixture(fixture);
      await env.vault.connect(env.b).deposit(false, U(40)); await env.vault.connect(env.a).deposit(true, U(40));
      await time.increase(27 * 3600);
      await expect(env.vault.startEpoch()).to.be.reverted;
    });
    it("locks price, coupon and a 7-day expiry", async () => {
      const env = await loadFixture(fixture);
      const ep = await started(env);
      expect(f(ep.p0)).to.equal(150);
      expect(Number(ep.expiry - ep.start)).to.equal(7 * DAY);
      expect(f(ep.coupon)).to.be.closeTo(0.05 + 0.075 * (0.6 / 0.75) ** 2, 1e-12);
    });
    it("can't start the next week while one is live", async () => {
      const env = await loadFixture(fixture);
      await started(env);
      await env.vault.connect(env.b).deposit(false, U(10)); await env.vault.connect(env.a).deposit(true, U(10));
      await expect(env.vault.startEpoch()).to.be.revertedWithCustomError(env.vault, "EpochLive");
    });
    it("new deposits go to the next week once one starts", async () => {
      const env = await loadFixture(fixture);
      await started(env);
      await env.vault.connect(env.b).deposit(false, U(10));
      expect(await env.vault.balanceOf(env.b.address, 3)).to.equal(U(10));
    });
  });

  describe("coupon curve", () => {
    for (const [s, j] of [[10, 90], [25, 75], [50, 50], [60, 40], [75, 25]]) {
      it(`senior ${s}% gets ${(100 * (0.05 + 0.075 * ((s / 100) / 0.75) ** 2)).toFixed(2)}% APR`, async () => {
        const { vault } = await loadFixture(fixture);
        expect(f(await vault.couponFor(U(s), U(j)))).to.be.closeTo(0.05 + 0.075 * ((s / 100) / 0.75) ** 2, 1e-12);
      });
    }
  });

  describe("settlement", () => {
    it("not before expiry", async () => {
      const env = await loadFixture(fixture); await started(env);
      const rid = (await env.feed.latestRoundData())[0];
      await expect(env.vault.settle(0, rid)).to.be.revertedWithCustomError(env.vault, "NotExpired");
    });
    it("not twice", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      const rid = await settleRound(env.feed, ep.expiry, 160);
      await env.vault.settle(0, rid);
      await expect(env.vault.settle(0, rid)).to.be.revertedWithCustomError(env.vault, "AlreadySettled");
    });
    it("not an epoch that never started", async () => {
      const { vault } = await loadFixture(fixture);
      await expect(vault.settle(0, 1)).to.be.revertedWithCustomError(vault, "NotStarted");
    });
    it("emergency unwind waits 14 days past expiry", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      await time.increaseTo(Number(ep.expiry) + 13 * DAY);
      await expect(env.vault.emergencyUnwind(0)).to.be.revertedWithCustomError(env.vault, "NotExpired");
    });
    it("emergency unwind settles at the start price", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      await time.increaseTo(Number(ep.expiry) + 15 * DAY);
      await env.vault.emergencyUnwind(0);
      expect(f((await env.vault.epochs(0)).pT)).to.equal(150);
    });
    it("redeeming before settlement fails", async () => {
      const env = await loadFixture(fixture); await started(env);
      await expect(env.vault.connect(env.a).redeem(0, true, U(1))).to.be.revertedWithCustomError(env.vault, "NotSettled");
    });
  });

  describe("receipts and multiple holders", () => {
    it("tranche receipts are transferable and redeemable by the new holder", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      await env.vault.connect(env.a).safeTransferFrom(env.a.address, env.c.address, 0, U(60), "0x");
      await env.vault.settle(0, await settleRound(env.feed, ep.expiry, 150));
      const before = await env.stock.balanceOf(env.c);
      await env.vault.connect(env.c).redeem(0, true, U(60));
      expect(await env.stock.balanceOf(env.c)).to.be.gt(before);
    });
    it("partial redemptions add up to the full payout", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      await env.vault.settle(0, await settleRound(env.feed, ep.expiry, 170));
      const before = await env.stock.balanceOf(env.b);
      for (let i = 0; i < 4; i++) await env.vault.connect(env.b).redeem(0, false, U(10));
      const got = (await env.stock.balanceOf(env.b)) - before;
      const e2 = await env.vault.epochs(0);
      expect(got).to.be.closeTo(e2.senior + e2.junior - e2.seniorOut, 4n);
    });
    it("splits pro rata between several seniors and juniors", async () => {
      const env = await loadFixture(fixture);
      const { vault, a, b, c, d, feed, stock } = env;
      await vault.connect(b).deposit(false, U(30)); await vault.connect(d).deposit(false, U(10));
      await vault.connect(a).deposit(true, U(45)); await vault.connect(c).deposit(true, U(15));
      await freshPrice(feed, 150); await vault.startEpoch();
      const ep = await vault.epochs(0);
      await vault.settle(0, await settleRound(feed, ep.expiry, 120));
      const out = async (u, sen, amt) => { const x = await stock.balanceOf(u); await vault.connect(u).redeem(0, sen, U(amt)); return f((await stock.balanceOf(u)) - x, 8); };
      const aa = await out(a, true, 45), cc = await out(c, true, 15), bb = await out(b, false, 30), dd = await out(d, false, 10);
      expect(aa / cc).to.be.closeTo(3, 1e-6);
      expect(bb / dd).to.be.closeTo(3, 1e-6);
      expect(aa + cc + bb + dd).to.be.closeTo(100, 1e-6);
    });
  });

  describe("admin", () => {
    it("only the owner can change parameters", async () => {
      const { vault, a } = await loadFixture(fixture);
      await expect(vault.connect(a).setParams(E(0.75), E(0.05), E(0.075), 7 * DAY, 26 * 3600, U(1))).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    });
    it("rejects a senior cap of 100%", async () => {
      const { vault, owner } = await loadFixture(fixture);
      await expect(vault.connect(owner).setParams(E(1), E(0.05), E(0.075), 7 * DAY, 26 * 3600, U(1))).to.be.revertedWith("bad params");
    });
    it("rejects a term under an hour", async () => {
      const { vault, owner } = await loadFixture(fixture);
      await expect(vault.connect(owner).setParams(E(0.75), E(0.05), E(0.075), 60, 26 * 3600, U(1))).to.be.revertedWith("bad params");
    });
    it("a live week keeps its own term when the owner changes the default", async () => {
      const env = await loadFixture(fixture); const ep = await started(env);
      await env.vault.connect(env.owner).setParams(E(0.75), E(0.05), E(0.075), 30 * DAY, 26 * 3600, ethers.MaxUint256);
      await env.vault.settle(0, await settleRound(env.feed, ep.expiry, 150));
      const e2 = await env.vault.epochs(0);
      const tau = 7 / 365, claim = 60 * (1 + f(e2.coupon) * tau);
      expect(f(e2.seniorOut, 8)).to.be.closeTo(claim, 1e-6);
    });
  });
});
