// Same formulas as StrataBS.sol / StrataTranche.sol / StrataMarket.sol.
export const R_F = 0.045
const YEAR = 365

const P = 0.2316419, B = [0.31938153, -0.356563782, 1.781477937, -1.821255978, 1.330274429]
export function cdf(x) {
  if (x > 10) return 1
  if (x < -10) return 0
  const a = Math.abs(x), t = 1 / (1 + P * a)
  const poly = t * (B[0] + t * (B[1] + t * (B[2] + t * (B[3] + t * B[4]))))
  const upper = 1 - Math.exp(-a * a / 2) / Math.sqrt(2 * Math.PI) * poly
  return x >= 0 ? upper : 1 - upper
}
const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI)

function d12(k, sigma, tau, r) {
  const st = sigma * Math.sqrt(tau)
  const d1 = (-Math.log(k) + (r + sigma * sigma / 2) * tau) / st
  return [d1, d1 - st, st]
}

export function bsCall(k, sigma, days, r = R_F) {
  const tau = days / YEAR
  if (tau <= 0) return Math.max(0, 1 - k)
  const [d1, d2] = d12(k, sigma, tau, r)
  return Math.max(0, cdf(d1) - k * Math.exp(-r * tau) * cdf(d2))
}

export function callGreeks(k, sigma, days, r = R_F) {
  const tau = days / YEAR
  const [d1, d2, st] = d12(k, sigma, tau, r)
  return {
    delta: cdf(d1),
    gamma: pdf(d1) / st,
    vega: pdf(d1) * Math.sqrt(tau) / 100,
    theta: (-pdf(d1) * sigma / (2 * Math.sqrt(tau)) - r * k * Math.exp(-r * tau) * cdf(d2)) / YEAR,
  }
}

// ---------------------------------------------------------------- tranche
export const TRANCHE = { uMax: 0.75, base: 0.05, slope: 0.075 }
export const trancheCoupon = (u) => TRANCHE.base + TRANCHE.slope * (u / TRANCHE.uMax) ** 2

export function tranche({ u, days }) {
  const c = trancheCoupon(u)
  const claim = u * (1 + c * days / YEAR)          // senior claim per $1 of vault
  return {
    coupon: c,
    leverage: 1 / (1 - u),
    seniorSafeTo: 1 - claim,                        // drop senior can absorb
    at(r) {                                         // value per $1 of vault
      const v = r, s = Math.min(claim, v)
      return { senior: s, junior: v - s, seniorRet: s / u - 1, juniorRet: (v - s) / (1 - u) - 1 }
    },
  }
}

// ----------------------------------------------------- protected note / yield
export const MARKET = { markup: 0.6, fee: 0.05, barrier: 1.05, maxPart: 5, days: 7 }
export const impliedVol = (base, util) => base * (1 + MARKET.markup * util * util)

// live: optional onchain quote { sigma, participation } that overrides the estimate
export function note({ floor, strike, days, sigmaBase, util, live }) {
  const sigma = live ? live.sigma : impliedVol(sigmaBase, util)
  const c = bsCall(strike, sigma, days)
  const part = live ? live.participation : Math.min((1 - floor) / c, MARKET.maxPart)
  const g = callGreeks(strike, sigma, days)
  return {
    sigma, callPrice: c, participation: part,
    greeks: { delta: g.delta * part, gamma: g.gamma * part, vega: g.vega * part, theta: g.theta * part },
    at(r) {                                         // per $1 deposited
      const upside = part * Math.max(0, r - strike)
      return { floor, upside, total: floor + upside, ret: floor + upside - 1 }
    },
  }
}

export function writer({ strike, days, sigmaBase, util }) {
  const sigma = impliedVol(sigmaBase, util)
  const prem = bsCall(strike, sigma, days) * (1 - MARKET.fee) * util
  return {
    sigma, premium: prem, apr: prem * YEAR / days,
    at(r) {                                         // per $1 of stock deposited
      const kept = (1 - util) * r + util * Math.min(r, strike)
      return { stock: kept, premium: prem, total: kept + prem, ret: kept + prem - 1, called: r >= MARKET.barrier }
    },
  }
}

// Realized-vol defaults per stock until the keeper posts live values
export const SIGMA = { NVDAc: .50, GOOGLc: .32, METAc: .40, SPCXc: .60, TSLAc: .65, AMZNc: .33, AAPLc: .27,
  MSTRc: .85, SNDKc: .70, ANTc: .55, MSFTc: .26, CRCLc: .80, INTCc: .55 }
