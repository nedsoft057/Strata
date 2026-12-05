const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { units, f, trancheEnv, freshPrice, settleRound } = require("./helpers");

// 5 senior shares x 10 price moves: every payout must add up to the vault, and
// senior must get exactly min(claim, vault) with claim = S * p0/pT * (1 + c*tau).
const SHARES = [0.1, 0.25, 0.5, 0.6, 0.75];
const MOVES = [-0.9, -0.6, -0.4, -0.25, -0.1, 0, 0.1, 0.25, 0.6, 1.5];

describe("StrataTranche: settlement grid (50 cases)", function () {
  const fixture = () => trancheEnv({ dec: 8, price: 150 });
  for (const u of SHARES) {
    for (const m of MOVES) {
      it(`senior ${u * 100}% of vault, stock ${m >= 0 ? "+" : ""}${(m * 100).toFixed(0)}%`, async () => {
        const { vault, stock, feed, a, b, dec } = await loadFixture(fixture);
        const total = 1000, S = Math.round(total * u), J = total - S;
        await vault.connect(b).deposit(false, units(J, dec));
        await vault.connect(a).deposit(true, units(S, dec));
        await freshPrice(feed, 150);
        await vault.startEpoch();
        const ep = await vault.epochs(0);
        const pT = 150 * (1 + m);
        await vault.settle(0, await settleRound(feed, ep.expiry, pT));

        const a0 = await stock.balanceOf(a), b0 = await stock.balanceOf(b);
        await vault.connect(a).redeem(0, true, units(S, dec));
        await vault.connect(b).redeem(0, false, units(J, dec));
        const sOut = (await stock.balanceOf(a)) - a0, jOut = (await stock.balanceOf(b)) - b0;

        // conservation: nothing created, nothing lost beyond rounding dust
        const dust = units(S, dec) + units(J, dec) - sOut - jOut;
        expect(dust).to.be.gte(0n);
        expect(dust).to.be.lte(2n);
        expect(await stock.balanceOf(vault)).to.equal(dust);

        // waterfall matches the model
        const tau = Number(ep.expiry - ep.start) / (365 * 86400);
        const claim = S * (150 / pT) * (1 + f(ep.coupon) * tau);
        expect(f(sOut, dec)).to.be.closeTo(Math.min(claim, total), 1e-6 * total);
        // seniors never lose while the vault covers their claim
        if (claim <= total) expect(f(sOut, dec) * pT).to.be.gte(S * 150 - 1e-6);
      });
    }
  }
});
