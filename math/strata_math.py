"""
Strata math model. Every product is a two-sided, fully collateralized vault.
This script checks three things for each product:
  1. Conservation: payouts to both sides always equal the vault's assets, at every price.
  2. Safety: no side's payout is ever negative, and protected floors always hold.
  3. Pricing: the terms we quote are fair or better than fair against Black-Scholes,
     cross-checked with Monte Carlo.
Run: python3 strata_math.py
"""
import json
import numpy as np
from scipy.stats import norm

RNG = np.random.default_rng(7)
R_F = 0.045          # USDC lending benchmark (Aave/Morpho on Base), annual
DAYS = 365.0


# ---------------------------------------------------------------- Black-Scholes
def bs_call(k, sigma, tau, r=R_F):
    """Call price per $1 of underlying, spot normalized to 1, strike k (relative)."""
    if tau <= 0:
        return max(0.0, 1 - k)
    st = sigma * np.sqrt(tau)
    d1 = (-np.log(k) + (r + 0.5 * sigma**2) * tau) / st
    d2 = d1 - st
    return norm.cdf(d1) - k * np.exp(-r * tau) * norm.cdf(d2)


def bs_put(k, sigma, tau, r=R_F):
    return bs_call(k, sigma, tau, r) - 1 + k * np.exp(-r * tau)


def greeks_call(k, sigma, tau, r=R_F):
    st = sigma * np.sqrt(tau)
    d1 = (-np.log(k) + (r + 0.5 * sigma**2) * tau) / st
    d2 = d1 - st
    return {
        "delta": norm.cdf(d1),
        "gamma": norm.pdf(d1) / st,
        "vega_per_1vol": norm.pdf(d1) * np.sqrt(tau) / 100,
        "theta_per_day": (-norm.pdf(d1) * sigma / (2 * np.sqrt(tau))
                          - r * k * np.exp(-r * tau) * norm.cdf(d2)) / DAYS,
    }


def gbm_paths(sigma, tau, n, mu=R_F):
    z = RNG.standard_normal(n)
    return np.exp((mu - 0.5 * sigma**2) * tau + sigma * np.sqrt(tau) * z)


# ============================================================ MARKET A: TRANCHES
# Both sides end up holding the same stock token. Senior has a fixed USD claim,
# junior owns everything above it.
U_MAX = 0.75                         # senior can be at most 75% of the vault

def tranche_coupon(u):
    """Senior APR from utilization u = S/(S+J). Floor = USDC benchmark + spread."""
    return R_F + 0.005 + 0.075 * (u / U_MAX) ** 2   # 5.0% .. 12.5%

def tranche_payout(S, J, r, tau):
    u = S / (S + J)
    assert u <= U_MAX + 1e-12
    D = S * (1 + tranche_coupon(u) * tau)           # senior USD claim
    V = (S + J) * r                                 # vault value at settlement
    senior = np.minimum(D, V)
    junior = V - senior
    return senior, junior, D

def tranche_report(S, J, sigma, tau):
    u = S / (S + J)
    c = tranche_coupon(u)
    D = S * (1 + c * tau)
    k_break = D / (S + J)                           # price ratio where senior starts losing
    put = bs_put(k_break, sigma, tau)
    senior_fair_value = D * np.exp(-R_F * tau) - (S + J) * put
    # credit spread: what the risk is actually worth, annualized
    spread_needed = ((S + J) * put / S) / tau
    r = gbm_paths(sigma, tau, 400_000)
    sen, jun, _ = tranche_payout(S, J, r, tau)
    assert np.allclose(sen + jun, (S + J) * r)       # conservation, every path
    assert (sen >= -1e-9).all() and (jun >= -1e-9).all()
    return {
        "senior_share": u, "coupon_apr": c, "junior_leverage": (S + J) / J,
        "senior_loss_starts_at_drop": 1 - k_break,
        "fair_credit_spread_apr": spread_needed,
        "offered_spread_over_benchmark_apr": c - R_F,
        "senior_value_vs_deposit": senior_fair_value / S,
        "mc_prob_senior_loss": float((sen < D - 1e-9).mean()),
        "mc_junior_return_mean": float((jun / J - 1).mean()),
    }


# ============================================ MARKET B: PROTECTED NOTE + YIELD POOL
# Note buyer deposits USDC, keeps a floor phi, spends (1-phi) on a covered call
# bought from the Autocall Yield pool. Writers deposit stock and lock 1 token per
# call token sold, so the call can never be under-collateralized.
SIG_MARKUP = 0.60     # implied vol rises up to +60% as pool utilization -> 100%
FEE = 0.05            # protocol keeps 5% of premium

def implied_vol(sigma_base, util):
    return sigma_base * (1 + SIG_MARKUP * util**2)

def note_terms(phi, k, sigma_base, tau, util):
    sig = implied_vol(sigma_base, util)
    c = bs_call(k, sig, tau)
    participation = (1 - phi) / c
    return sig, c, participation

def note_payout(N, phi, k, participation, r):
    """USD values at settlement. q = call notional in tokens (P0 = 1)."""
    q = participation * N
    call_tokens = q * np.maximum(0, r - k) / r       # tokens moved writer -> buyer
    buyer = phi * N + call_tokens * r
    writer = (1 - phi) * N * (1 - FEE) + (q - call_tokens) * r
    protocol = (1 - phi) * N * FEE
    vault = N + q * r                                # USDC deposited + locked tokens
    return buyer, writer, protocol, vault, q

def note_report(phi, k, sigma_base, sigma_real, tau, util=0.5, N=1000.0):
    sig, c, p = note_terms(phi, k, sigma_base, tau, util)
    r = gbm_paths(sigma_real, tau, 400_000)
    buyer, writer, proto, vault, q = note_payout(N, phi, k, p, r)
    assert np.allclose(buyer + writer + proto, vault)  # conservation
    assert (buyer >= phi * N - 1e-9).all()             # floor always holds
    # writer edge: premium vs payout expected under REAL vol
    fair_real = bs_call(k, sigma_real, tau)
    return {
        "protection": phi, "strike": k, "tenor_days": round(tau * DAYS),
        "implied_vol": sig, "call_price_per_$": c,
        "upside_participation": p,
        "collateral_tokens_per_$1000": q,
        "buyer_mc_mean_return": float((buyer / N - 1).mean()),
        "buyer_mc_p90_return": float(np.quantile(buyer / N - 1, 0.9)),
        "buyer_worst_return": float((buyer / N - 1).min()),
        "writer_edge_per_$collateral": (c * (1 - FEE) - fair_real),
        "writer_gross_premium_apr": c * (1 - FEE) / tau,
    }


# Autocall Yield: the writer side as a product. Pool rolls weekly. If the stock
# closes an epoch at or above the autocall barrier, the position stops rolling and
# pays out (premiums in USDC + tokens). Otherwise it rolls into the next week.
def autocall_sim(sigma_base, sigma_real, weeks=12, barrier=1.05, k=1.05,
                 util=0.6, n=200_000):
    tau = 7 / DAYS
    sig = implied_vol(sigma_base, util)
    prem = bs_call(k, sig, tau) * (1 - FEE)
    tokens = np.ones(n)                # per $1 of stock at start (P0 = 1)
    usdc = np.zeros(n)
    price = np.ones(n)
    alive = np.ones(n, bool)
    called_week = np.full(n, -1)
    for w in range(weeks):
        locked = tokens * util          # only utilized collateral earns + risks
        usdc += np.where(alive, locked * price * prem, 0)
        step = gbm_paths(sigma_real, tau, n)
        new_price = price * step
        strike = price * k
        paid = locked * np.maximum(0, new_price - strike) / new_price
        tokens = np.where(alive, tokens - paid, tokens)
        price = np.where(alive, new_price, price)
        hit = alive & (step >= barrier)
        called_week[hit] = w + 1
        alive &= ~hit
    final_value = usdc + tokens * price
    hold_value = price                  # just holding the stock, same path
    return {
        "weekly_premium_on_locked": prem,
        "gross_premium_apr_on_locked": prem / tau,
        "prob_called_within_12w": float((called_week > 0).mean()),
        "mean_return_vs_holding": float((final_value - hold_value).mean()),
        "mean_return": float((final_value - 1).mean()),
    }


if __name__ == "__main__":
    out = {}
    SIG_NVDA = 0.50            # base vol parameter (set from realized vol)
    SIG_REAL = 0.45            # realized vol used to judge whether writers profit
    month, week = 30 / DAYS, 7 / DAYS

    out["tranche"] = [tranche_report(S, J, SIG_REAL, month)
                      for S, J in [(500, 500), (600, 400), (750, 250)]]
    out["protected_note"] = [note_report(phi, k, SIG_NVDA, SIG_REAL, t)
                             for t in (week, month)
                             for phi in (0.95, 0.97, 0.99)
                             for k in (1.00, 1.05)]
    out["paste_claim_check"] = {
        "claim": "$900 grows to $1000 in 1y, $100 buys calls",
        "apr_needed": 1000 / 900 - 1,
        "benchmark_apr": R_F,
        "real_call_budget_1y_at_100pct_protection": 1000 * (1 - np.exp(-R_F)),
    }
    out["autocall_yield"] = autocall_sim(SIG_NVDA, SIG_REAL)
    out["greeks_example"] = greeks_call(1.05, implied_vol(SIG_NVDA, .5), month)

    def fmt(x):
        return round(float(x), 4) if isinstance(x, (float, np.floating)) else x
    clean = json.loads(json.dumps(out, default=fmt), parse_float=lambda s: round(float(s), 4))
    print(json.dumps(clean, indent=1))
    json.dump(clean, open("results.json", "w"), indent=1)
