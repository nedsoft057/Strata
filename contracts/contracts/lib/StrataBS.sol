// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {SD59x18, sd, ZERO} from "@prb/math/src/SD59x18.sol";

/// @title StrataBS
/// @notice Black-Scholes call pricing in 18-decimal fixed point, spot normalized to 1.
/// @dev Normal CDF uses Abramowitz & Stegun 26.2.17 (max error 7.5e-8).
library StrataBS {
    int256 internal constant WAD = 1e18;
    int256 internal constant YEAR = 365 days;

    // A&S constants, scaled to 1e18
    int256 private constant P = 231641900000000000;
    int256 private constant B1 = 319381530000000000;
    int256 private constant B2 = -356563782000000000;
    int256 private constant B3 = 1781477937000000000;
    int256 private constant B4 = -1821255978000000000;
    int256 private constant B5 = 1330274429000000000;
    int256 private constant INV_SQRT_2PI = 398942280401432678;

    /// @notice Standard normal CDF.
    function cdf(SD59x18 x) internal pure returns (SD59x18) {
        int256 xi = x.unwrap();
        if (xi > 10 * WAD) return sd(WAD);
        if (xi < -10 * WAD) return ZERO;
        SD59x18 ax = x.abs();
        SD59x18 t = sd(WAD).div(sd(WAD).add(sd(P).mul(ax)));
        SD59x18 poly = sd(B5);
        poly = poly.mul(t).add(sd(B4));
        poly = poly.mul(t).add(sd(B3));
        poly = poly.mul(t).add(sd(B2));
        poly = poly.mul(t).add(sd(B1));
        poly = poly.mul(t);
        SD59x18 pdf = sd(INV_SQRT_2PI).mul(ax.mul(ax).div(sd(2 * WAD)).mul(sd(-WAD)).exp());
        SD59x18 upper = sd(WAD).sub(pdf.mul(poly));
        return xi >= 0 ? upper : sd(WAD).sub(upper);
    }

    /// @notice Call price per 1 unit of spot.
    /// @param k strike as a fraction of spot (1.05e18 = 5% out of the money)
    /// @param sigma annualized implied vol (0.5e18 = 50%)
    /// @param tauSeconds time to expiry in seconds
    /// @param r annualized risk-free rate
    function call(int256 k, int256 sigma, uint256 tauSeconds, int256 r) internal pure returns (int256) {
        require(k > 0 && sigma > 0, "BS: bad input");
        if (tauSeconds == 0) return k < WAD ? WAD - k : int256(0);
        SD59x18 tau = sd(int256(tauSeconds) * WAD / YEAR);
        SD59x18 sK = sd(k);
        SD59x18 sSig = sd(sigma);
        SD59x18 sR = sd(r);
        SD59x18 st = sSig.mul(tau.sqrt());
        SD59x18 d1 = sK.ln().mul(sd(-WAD)).add(sR.add(sSig.mul(sSig).div(sd(2 * WAD))).mul(tau)).div(st);
        SD59x18 d2 = d1.sub(st);
        SD59x18 disc = sR.mul(tau).mul(sd(-WAD)).exp();
        SD59x18 price = cdf(d1).sub(sK.mul(disc).mul(cdf(d2)));
        int256 p = price.unwrap();
        return p > 0 ? p : int256(0);
    }
}
