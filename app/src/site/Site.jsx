import { useEffect, useMemo, useState } from 'react'
import Mark from '../Mark.jsx'
import StrataChart from '../Strata.jsx'
import { tranche, note, writer, SIGMA, MARKET } from '../math.js'
import { readPrices, stocks } from '../prices.js'

const GITHUB = 'https://github.com/nedsoft057/Strata'
const tick = (s) => s.replace(/c$/, '')
const usd = (x) => x.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const pct = (x, d = 1) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%`
const shortName = (n) => n.replace(/,? (Inc|Corporation|PBC|Platforms|Group|Holdings|Inc\.).*$/, '')

function usePrices() {
  const [p, setP] = useState({})
  useEffect(() => {
    let on = true
    const load = () => readPrices().then((x) => on && setP(x)).catch(() => {})
    load(); const id = setInterval(load, 30_000)
    return () => { on = false; clearInterval(id) }
  }, [])
  return p
}

export default function Site() {
  const prices = usePrices()
  const priceOf = (s) => prices[s.symbol]?.price ?? Number(s.nav)
  return (
    <>
      <Nav />
      <main>
        <Hero prices={prices} />
        <Band prices={prices} priceOf={priceOf} />
        <Products />
        <Playground />
        <Proof />
        <Stocks priceOf={priceOf} live={Object.keys(prices).length > 0} />
      </main>
      <Finale />
    </>
  )
}

function Nav() {
  return (
    <header className="nav">
      <a className="brand" href="/" aria-label="Strata home"><Mark tone="light" size={30} /><span>strata</span></a>
      <nav className="nav-links" aria-label="Sections">
        <a href="#products">Products</a><a href="#try">Try it</a><a href="#proof">The math</a><a href={GITHUB}>GitHub</a>
      </nav>
      <a className="btn btn-ink" href="/app/">Open the terminal</a>
    </header>
  )
}

function Hero({ prices }) {
  const nvda = prices.NVDAc?.price ?? Number(stocks.find((s) => s.symbol === 'NVDAc').nav)
  const t = tranche({ u: 0.6, days: 7 })
  const w = writer({ strike: 1.05, days: 7, sigmaBase: SIGMA.NVDAc, util: 0.6 })
  return (
    <section className="hero">
      <h1 className="hero-title"><span>Every stock,</span> <span>in layers.</span></h1>
      <p className="hero-sub">
        Pick a stock, then pick your layer. Sit on the floor and earn a fixed rate, ride the upside with leverage,
        or collect premium off the top every week.
      </p>
      <div className="hero-ctas">
        <a className="btn btn-ink btn-lg" href="/app/">Open the terminal</a>
        <a className="btn btn-ghost btn-lg" href="#products">Explore the layers</a>
      </div>
      <div className="stage">
        <picture>
          <source media="(max-width: 700px)" srcSet="/scenes/hero-sm.webp" />
          <img className="stage-img" src="/scenes/hero.webp" alt="A layered rock shaped like a rising stock chart. One character rides the rising top, one mines coins off the crust, one guards coins on the bottom layer." width="2000" height="1116" />
        </picture>
        <a className="chip chip-price" href="/app/?sym=NVDAc">
          <img src="/logos/NVDAc.png" alt="" width="28" height="28" />
          <span><b>NVDA</b><em>{usd(nvda)}</em></span>
          <i className="live">Live</i>
        </a>
        <a className="chip chip-up" href="/app/?product=tranche">
          <i className="dot dot-up" /><span className="chip-k">Upside layer</span>
          <strong>{t.leverage.toFixed(1)}x NVDA</strong><span className="chip-s">Leverage, no liquidations</span>
        </a>
        <a className="chip chip-crust" href="/app/?product=yield">
          <i className="dot dot-crust" /><span className="chip-k">Crust layer</span>
          <strong>+{(w.premium * 100).toFixed(2)}% a week</strong><span className="chip-s">Premium from note buyers</span>
        </a>
        <a className="chip chip-floor" href="/app/?product=note">
          <i className="dot dot-floor" /><span className="chip-k">Floor layer</span>
          <strong>{(t.coupon * 100).toFixed(1)}% fixed</strong><span className="chip-s">Safe unless NVDA drops {(t.seniorSafeTo * 100).toFixed(0)}%</span>
        </a>
      </div>
      <p className="hero-note">Fully collateralized. Settled by Chainlink on Base. Live on 13 stocks.</p>
    </section>
  )
}

function Band({ prices, priceOf }) {
  const row = stocks.map((s) => (
    <span className="tape-item" key={s.symbol}><img src={`/logos/${s.symbol}.png`} alt="" width="22" height="22" /><b>{tick(s.symbol)}</b>{usd(priceOf(s))}</span>
  ))
  return (
    <section className="band" aria-label="Strata in numbers">
      <div className="tape" aria-label="Live stock prices">
        <div className="tape-track">{row}{row}</div>
      </div>
      <div className="stats">
        <div><strong>13</strong><span>stocks with live Chainlink prices</span></div>
        <div><strong>3</strong><span>products cut from one stock</span></div>
        <div><strong>100%</strong><span>of every payout locked up front</span></div>
        <div><strong>0</strong><span>liquidations, by design</span></div>
      </div>
      <p className="band-foot">{Object.keys(prices).length ? 'Prices stream from Chainlink feeds on Base mainnet.' : 'Connecting to Chainlink feeds on Base…'}</p>
    </section>
  )
}

// small static payoff sketches for the product cards
function MiniPayoff({ kind }) {
  const xs = Array.from({ length: 41 }, (_, i) => -0.3 + i * 0.015)
  const t = tranche({ u: 0.6, days: 7 }), n = note({ floor: 0.95, strike: 1.05, days: 7, sigmaBase: 0.5, util: 0.3 }), w = writer({ strike: 1.05, days: 7, sigmaBase: 0.5, util: 0.6 })
  const f = { note: (m) => n.at(1 + m).ret, tranche: (m) => t.at(1 + m).juniorRet * 0.55, yield: (m) => w.at(1 + m).ret }[kind]
  const sx = (m) => ((m + 0.3) / 0.6) * 200, sy = (r) => 60 - r * 120
  const d = xs.map((m, i) => `${i ? 'L' : 'M'}${sx(m).toFixed(1)} ${sy(Math.max(-0.4, Math.min(0.4, f(m)))).toFixed(1)}`).join('')
  const hold = `M0 ${sy(-0.3)}L200 ${sy(0.3)}`
  return (
    <svg className="mini" viewBox="0 0 200 120" aria-hidden="true">
      <line x1="0" x2="200" y1="60" y2="60" className="mini-zero" />
      <path d={hold} className="mini-hold" />
      <path d={d} className={`mini-line mini-${kind}`} />
    </svg>
  )
}

const PRODUCTS = [
  { id: 'note', img: 'floor', name: 'Protected note', line: 'Upside, with a floor under you.', tone: 'slate',
    points: ['Keep 90 to 99% of your USDC whatever happens', "Earn the stock's move past a strike you pick", 'Priced by Black-Scholes in the contract'], cta: 'Build a note' },
  { id: 'tranche', img: 'upside', name: 'Tranches', line: 'A fixed rate, or leverage. Your call.', tone: 'ochre',
    points: ['Seniors earn up to 12.5% and only lose after a deep drop', 'Juniors get up to 4x with no funding payments', 'No liquidations, just a known worst case'], cta: 'Pick a side' },
  { id: 'yield', img: 'crust', name: 'Autocall yield', line: 'Put stock you already hold to work.', tone: 'chalk',
    points: ['Earn weekly premium from note buyers', 'Exits on its own after a strong week', 'Your stock comes back with the premium'], cta: 'Start earning' },
]

function Products() {
  return (
    <section className="section" id="products">
      <div className="section-head">
        <h2>One stock. Pick your layer.</h2>
        <p>Each product is a different slice of the same stock. Choose the one that matches how you think it will move.</p>
      </div>
      <div className="cards">
        {PRODUCTS.map((p) => (
          <article key={p.id} className={`card card-${p.tone}`}>
            <div className="card-media"><img src={`/scenes/${p.img}.webp`} alt="" loading="lazy" width="410" height="520" /></div>
            <div className="card-body">
              <h3>{p.name}</h3>
              <p className="card-line">{p.line}</p>
              <MiniPayoff kind={p.id} />
              <ul>{p.points.map((x) => <li key={x}>{x}</li>)}</ul>
              <a className="card-cta" href={`/app/?product=${p.id}`}>{p.cta}</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function Playground() {
  const [kind, setKind] = useState('tranche')
  const [move, setMove] = useState(0.12)
  const t = useMemo(() => tranche({ u: 0.6, days: 7 }), [])
  const n = useMemo(() => note({ floor: 0.95, strike: 1.05, days: 7, sigmaBase: SIGMA.NVDAc, util: 0.3 }), [])
  const w = useMemo(() => writer({ strike: 1.05, days: 7, sigmaBase: SIGMA.NVDAc, util: 0.6 }), [])
  const cfg = {
    tranche: {
      range: [-0.5, 0.5], yMax: 1.6, marks: [{ at: -t.seniorSafeTo, label: 'Senior starts losing' }],
      layers: [{ key: 'senior', label: 'Senior', color: 'var(--l-senior)', value: (r) => t.at(r).senior }, { key: 'junior', label: 'Junior', color: 'var(--l-junior)', value: (r) => t.at(r).junior }],
      read: () => { const a = t.at(1 + move); return [['Senior', pct(a.seniorRet, 2)], ['Junior', pct(a.juniorRet)], ['Holding NVDA', pct(move)]] },
    },
    note: {
      range: [-0.3, 0.3], yMax: 1.9, marks: [{ at: 0.05, label: 'Strike' }],
      layers: [{ key: 'floor', label: 'Floor (USDC)', color: 'var(--l-senior)', value: (r) => n.at(r).floor }, { key: 'up', label: 'Upside', color: 'var(--l-junior)', value: (r) => n.at(r).upside }],
      read: () => [['Note', pct(n.at(1 + move).ret)], ['Worst case', '-5.0%'], ['Holding NVDA', pct(move)]],
    },
    yield: {
      range: [-0.2, 0.2], yMin: 0.78, yMax: 1.22, marks: [{ at: MARKET.barrier - 1, label: 'Autocall' }],
      layers: [{ key: 'stock', label: 'Your stock', color: 'var(--l-senior)', value: (r) => w.at(r).stock }, { key: 'prem', label: 'Premium', color: 'var(--l-junior)', value: (r) => w.at(r).premium }],
      read: () => { const a = w.at(1 + move); return [['Week', pct(a.ret, 2)], ['Premium', pct(w.premium, 2)], ['Holding NVDA', pct(move)]] },
    },
  }[kind]
  const clamp = (m) => Math.max(cfg.range[0], Math.min(cfg.range[1], m))
  return (
    <section className="play" id="try" aria-label="Try the payoff">
      <div className="play-head">
        <h2>Move the stock. Watch the layers.</h2>
        <p>This is the real payoff on NVDA, drawn the way the vault settles it. Drag across the chart.</p>
        <div className="play-tabs" role="group" aria-label="Product">
          {[['tranche', 'Tranches'], ['note', 'Protected note'], ['yield', 'Autocall yield']].map(([id, l]) => (
            <button key={id} className={kind === id ? 'on' : ''} aria-pressed={kind === id} onClick={() => { setKind(id); setMove((m) => clamp(m)) }}>{l}</button>
          ))}
        </div>
      </div>
      <div className="play-board">
        <div className="play-legend">{cfg.layers.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}<span><i className="dash" />Holding the stock</span></div>
        <StrataChart layers={cfg.layers} range={cfg.range} yMin={cfg.yMin} yMax={cfg.yMax} move={clamp(move)} onMove={setMove} marks={cfg.marks} />
        <dl className="play-read">{cfg.read().map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    </section>
  )
}

function Proof() {
  return (
    <section className="proof" id="proof">
      <h2>Every payout is covered before it's promised.</h2>
      <div className="proof-grid">
        <div><strong>400,000 price paths</strong><p>Simulated for each product. What each side is paid always adds up to what is in the vault.</p></div>
        <div><strong>Black-Scholes onchain</strong><p>Notes are priced inside the contract, within 1.4e-7 of the textbook reference.</p></div>
        <div><strong>First price after expiry</strong><p>Settlement proves it used the first Chainlink round, so nobody can pick a better one.</p></div>
      </div>
      <a className="btn btn-ink btn-lg" href={`${GITHUB}/blob/main/MATH.md`}>Read the math</a>
    </section>
  )
}

function Stocks({ priceOf, live }) {
  return (
    <section className="section" aria-label="Stocks">
      <div className="section-head">
        <h2>Thirteen stocks, live.</h2>
        <p>{live ? 'Prices update every 30 seconds from Chainlink on Base.' : 'Reading prices from Chainlink on Base…'}</p>
      </div>
      <div className="stock-grid">
        {stocks.map((s) => (
          <a key={s.symbol} className="stock" href={`/app/?sym=${s.symbol}`}>
            <span className="stock-top">
              <img className="stock-logo" src={`/logos/${s.symbol}.png`} alt="" width="52" height="52" loading="lazy" />
              <span className="stock-vol">{((SIGMA[s.symbol] ?? 0.5) * 100).toFixed(0)}% vol</span>
            </span>
            <span className="stock-sym">{tick(s.symbol)}</span>
            <span className="stock-name">{shortName(s.name)}</span>
            <span className="stock-px">{usd(priceOf(s))}</span>
            <span className="stock-src">Chainlink price on Base</span>
            <span className="stock-open">Open in terminal</span>
          </a>
        ))}
      </div>
    </section>
  )
}

function Finale() {
  return (
    <footer className="finale">
      <div className="finale-sky">
        <h2>Your first layer starts here.</h2>
        <div className="hero-ctas">
          <a className="btn btn-chalk btn-lg" href="/app/">Open the terminal</a>
          <a className="btn btn-line btn-lg" href={GITHUB}>View on GitHub</a>
        </div>
      </div>
      <img className="finale-scene" src="/scenes/canyon.webp" alt="" width="1584" height="672" />
      <div className="foot">
        <div className="foot-brand">
          <a className="brand brand-chalk" href="/"><Mark tone="dark" size={30} /><span>strata</span></a>
          <p>Every stock, in layers. Built on Base.</p>
        </div>
        <div className="foot-cols">
          <div><h4>Product</h4><a href="/app/">Terminal</a><a href="#products">Products</a><a href="#try">Try it</a></div>
          <div><h4>Project</h4><a href={GITHUB}>GitHub</a><a href={`${GITHUB}/blob/main/MATH.md`}>The math</a><a href="https://base.org">Built on Base</a></div>
        </div>
        <p className="foot-legal">Experimental and unaudited. Not available to US persons. Tokenized stocks are only available to eligible users outside the US. Nothing here is investment advice. © 2026 Strata</p>
      </div>
    </footer>
  )
}
