import { useEffect, useMemo, useState } from 'react'
import { useAccount, useConnect, useDisconnect } from 'wagmi'
import { parseUnits } from 'viem'
import StrataChart from './Strata.jsx'
import { tranche, note, writer, TRANCHE, MARKET, SIGMA } from './math.js'
import { stocks, readPrices, DEPLOYMENTS, trancheAbi, marketAbi, vaultClient } from './chain.js'
import { useStrata } from './useStrata.js'
import Positions from './Positions.jsx'
import Mark from './Mark.jsx'

const tick = (s) => s.replace(/c$/, '')
const pct = (x, d = 1) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%`
const pctU = (x, d = 1) => `${(x * 100).toFixed(d)}%`
const usd = (x) => x.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: x < 10 ? 2 : 0 })

const PRODUCTS = [
  { id: 'tranche', name: 'Tranches', blurb: 'Split one stock into a fixed-rate senior side and a leveraged junior side.' },
  { id: 'note', name: 'Protected note', blurb: 'Keep a floor on your USDC and take the stock’s upside past a strike.' },
  { id: 'yield', name: 'Autocall yield', blurb: 'Earn weekly premium on stock you hold. Exits automatically after a strong week.' },
]

export default function App() {
  const [prices, setPrices] = useState({})
  // deep links from the site: /app/?sym=TSLAc&product=note
  const q = new URLSearchParams(window.location.search)
  const [sym, setSym] = useState(stocks.some((s) => s.symbol === q.get('sym')) ? q.get('sym') : 'NVDAc')
  const [product, setProduct] = useState(['tranche', 'note', 'yield'].includes(q.get('product')) ? q.get('product') : 'tranche')
  const [move, setMove] = useState(0.12)
  const [view, setView] = useState('trade')

  useEffect(() => {
    let on = true
    const load = () => readPrices().then((p) => on && setPrices(p)).catch(() => {})
    load(); const id = setInterval(load, 30_000)
    return () => { on = false; clearInterval(id) }
  }, [])

  const stock = stocks.find((s) => s.symbol === sym)
  const spot = prices[sym]?.price ?? Number(stock.nav)

  return (
    <div className="shell">
      <header className="bar">
        <a className="wordmark" href="/" aria-label="Strata home"><Mark tone="dark" size={28} />strata</a>
        <p className="bar-note">Structured products on tokenized stocks, settled by Chainlink on Base</p>
        <nav className="views" aria-label="Views">
          {[['trade', 'Trade'], ['positions', 'Positions']].map(([id, label]) => (
            <button key={id} className={view === id ? 'view on' : 'view'} onClick={() => setView(id)} aria-pressed={view === id}>{label}</button>
          ))}
        </nav>
        <Wallet />
      </header>

      <aside className="tape" aria-label="Stocks">
        <h2 className="pane-title">Stocks with live feeds</h2>
        <ul>
          {stocks.map((s) => {
            const p = prices[s.symbol]?.price ?? Number(s.nav)
            return (
              <li key={s.symbol}>
                <button className={s.symbol === sym && view === 'trade' ? 'row on' : 'row'} onClick={() => { setSym(s.symbol); setView('trade') }} aria-pressed={s.symbol === sym}>
                  <img className="row-logo" src={`/logos/${s.symbol}.png`} alt="" width="34" height="34" />
                  <span className="row-sym">{tick(s.symbol)}</span>
                  <span className="row-px">{usd(p)}</span>
                  <span className="row-name">{s.name.replace(/,? (Inc|Corporation|PBC|Platforms|Group|Inc\.).*$/, '')}</span>
                  <span className="row-vol">{pctU(SIGMA[s.symbol] ?? .5, 0)} vol</span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="tape-foot">{Object.keys(prices).length ? 'Prices from Chainlink NAV feeds, Base mainnet' : 'Loading Chainlink feeds…'}</p>
      </aside>

      {view === 'positions' ? <main className="desk"><Positions onTrade={() => setView('trade')} /></main> : <main className="desk">
        <div className="desk-head">
          <div>
            <h1 className="desk-title">{tick(sym)} <span className="desk-px">{usd(spot)}</span></h1>
            <p className="desk-sub">{stock.name}</p>
          </div>
          <nav className="tabs" aria-label="Products">
            {PRODUCTS.map((p) => (
              <button key={p.id} className={p.id === product ? 'tab on' : 'tab'} onClick={() => setProduct(p.id)} aria-pressed={p.id === product}>{p.name}</button>
            ))}
          </nav>
        </div>
        <p className="desk-blurb">{PRODUCTS.find((p) => p.id === product).blurb}</p>
        {product === 'tranche' && <TrancheDesk sym={sym} spot={spot} move={move} setMove={setMove} />}
        {product === 'note' && <NoteDesk sym={sym} spot={spot} move={move} setMove={setMove} />}
        {product === 'yield' && <YieldDesk sym={sym} spot={spot} move={move} setMove={setMove} />}
      </main>}
    </div>
  )
}

// ------------------------------------------------------------------ tranches
function TrancheDesk({ sym, spot, move, setMove }) {
  const [u, setU] = useState(0.6)
  const [side, setSide] = useState('junior')
  const [amt, setAmt] = useState('1')
  const t = useMemo(() => tranche({ u, days: 7 }), [u])
  const at = t.at(1 + move)
  const layers = [
    { key: 'senior', label: 'Senior', color: 'var(--l-senior)', value: (r) => t.at(r).senior },
    { key: 'junior', label: 'Junior', color: 'var(--l-junior)', value: (r) => t.at(r).junior },
  ]
  const tokens = Number(amt) || 0
  return (
    <Layout
      chart={<StrataChart layers={layers} range={[-0.5, 0.5]} yMax={1.6} move={move} onMove={setMove}
        marks={[{ at: -t.seniorSafeTo, label: 'Senior starts losing' }]} />}
      legend={layers}
      readout={[
        ['Senior return', pct(at.seniorRet, 2), 'senior'],
        ['Junior return', pct(at.juniorRet, 1), 'junior'],
        ['Holding the stock', pct(move, 1)],
      ]}
      controls={<>
        <Slider label="Senior share of the vault" value={u} min={0.1} max={TRANCHE.uMax} step={0.01} fmt={pctU} onChange={setU}
          hint="More senior money means a higher senior rate and more junior leverage." />
      </>}
      ticket={<Ticket
        sym={sym}
        sides={[['senior', 'Senior'], ['junior', 'Junior']]} side={side} setSide={setSide}
        amount={amt} setAmount={setAmt} unit={tick(sym)} usdValue={tokens * spot}
        terms={side === 'senior'
          ? [['Fixed rate', pctU(t.coupon, 2) + ' APR'], ['Protected until a drop of', pctU(t.seniorSafeTo, 1)], ['Term', '7 days']]
          : [['Leverage', t.leverage.toFixed(2) + 'x'], ['Pays senior', pctU(t.coupon, 2) + ' APR'], ['Term', '7 days']]}
        action={side === 'senior' ? 'Deposit as senior' : 'Deposit as junior'}
        run={(s, d) => { const a = parseUnits(amt || '0', 8); return s.approveAndSend(d.stock, a, d.tranche, trancheAbi, 'deposit', [side === 'senior', a]) }}
      />}
    />
  )
}

// -------------------------------------------------------------- protected note
function NoteDesk({ sym, spot, move, setMove }) {
  const [floor, setFloor] = useState(0.95)
  const [strike, setStrike] = useState(1.05)
  const [amt, setAmt] = useState('1000')
  const sigmaBase = SIGMA[sym] ?? 0.5
  const [live, setLive] = useState(null)
  // ask the contract for the real price whenever the terms change (debounced)
  useEffect(() => {
    const d = DEPLOYMENTS[sym]
    setLive(null)
    if (!d?.market || !(Number(amt) > 0)) return
    let off = false
    const id = setTimeout(async () => {
      try {
        const q = await vaultClient.readContract({ address: d.market, abi: marketAbi, functionName: 'quote',
          args: [parseUnits(amt, 6), parseUnits(floor.toFixed(4), 18), parseUnits(strike.toFixed(4), 18)] })
        if (!off) setLive({ sigma: Number(q.sigma) / 1e18, participation: Number(q.participation) / 1e18 })
      } catch { /* no live week yet: keep the estimate */ }
    }, 300)
    return () => { off = true; clearTimeout(id) }
  }, [sym, floor, strike, amt])
  const n = useMemo(() => note({ floor, strike, days: 7, sigmaBase, util: 0.3, live }), [floor, strike, sigmaBase, live])
  const at = n.at(1 + move)
  const layers = [
    { key: 'floor', label: 'Your floor (USDC)', color: 'var(--l-senior)', value: (r) => n.at(r).floor },
    { key: 'upside', label: 'Your upside (stock)', color: 'var(--l-junior)', value: (r) => n.at(r).upside },
  ]
  const usdIn = Number(amt) || 0
  return (
    <Layout
      chart={<StrataChart layers={layers} range={[-0.3, 0.3]} yMax={1.9} move={move} onMove={setMove}
        marks={[{ at: strike - 1, label: 'Strike' }]} />}
      legend={layers}
      readout={[
        ['Note return', pct(at.ret, 1), 'note'],
        ['On ' + usd(usdIn), usd(usdIn * at.total)],
        ['Holding the stock', pct(move, 1)],
      ]}
      controls={<>
        <Slider label="Floor" value={floor} min={0.9} max={0.99} step={0.01} fmt={pctU} onChange={setFloor}
          hint="The share of your USDC you get back no matter what." />
        <Slider label="Strike" value={strike} min={1} max={1.3} step={0.01} fmt={(x) => pct(x - 1, 0)} onChange={setStrike}
          hint="Upside counts from here. Higher strikes buy more participation." />
      </>}
      ticket={<Ticket
        sym={sym} amount={amt} setAmount={setAmt} unit="USDC" usdValue={usdIn}
        terms={[
          [live ? 'Upside participation (live quote)' : 'Upside participation (estimate)', pctU(n.participation, 0) + (n.participation >= MARKET.maxPart ? ' (cap)' : '')],
          ['Worst case', usd(usdIn * floor)],
          ['Implied vol', pctU(n.sigma, 1)],
          ['Term', '7 days'],
        ]}
        greeks={n.greeks} notional={usdIn}
        action="Buy note"
        run={async (s, d) => {
          const a = parseUnits(amt || '0', 6)
          const f = parseUnits(floor.toFixed(4), 18), k = parseUnits(strike.toFixed(4), 18)
          // price against the live pool, then allow 2% slippage on participation
          const q = await vaultClient.readContract({ address: d.market, abi: marketAbi, functionName: 'quote', args: [a, f, k] })
          return s.approveAndSend(d.usdc, a, d.market, marketAbi, 'buyNote', [a, f, k, (q.participation * 98n) / 100n])
        }}
      />}
    />
  )
}

// --------------------------------------------------------------- autocall yield
function YieldDesk({ sym, spot, move, setMove }) {
  const [util, setUtil] = useState(0.6)
  const [amt, setAmt] = useState('1')
  const sigmaBase = SIGMA[sym] ?? 0.5
  const w = useMemo(() => writer({ strike: 1.05, days: 7, sigmaBase, util }), [sigmaBase, util])
  const at = w.at(1 + move)
  const layers = [
    { key: 'stock', label: 'Your stock', color: 'var(--l-senior)', value: (r) => w.at(r).stock },
    { key: 'prem', label: 'Premium earned (USDC)', color: 'var(--l-junior)', value: (r) => w.at(r).premium },
  ]
  const tokens = Number(amt) || 0
  return (
    <Layout
      chart={<StrataChart layers={layers} range={[-0.2, 0.2]} yMin={0.78} yMax={1.22} move={move} onMove={setMove}
        marks={[{ at: MARKET.barrier - 1, label: 'Autocall' }]} />}
      legend={layers}
      readout={[
        ['Week return', pct(at.ret, 2), 'yield'],
        ['Holding the stock', pct(move, 1)],
        ['Next week', at.called ? 'Autocalled, paid out' : 'Rolls over'],
      ]}
      controls={<>
        <Slider label="Pool utilization" value={util} min={0.1} max={1} step={0.05} fmt={pctU} onChange={setUtil}
          hint="Share of the pool backing notes this week. Busier pools quote higher vol and earn more." />
      </>}
      ticket={<Ticket
        sym={sym} amount={amt} setAmount={setAmt} unit={tick(sym)} usdValue={tokens * spot}
        terms={[
          ['Premium this week', pctU(w.premium, 2)],
          ['Annualized', pctU(w.apr, 0)],
          ['Upside capped at', '+5% per week'],
          ['Autocall barrier', '+5% at the weekly close'],
        ]}
        action="Deposit stock"
        run={(s, d) => { const a = parseUnits(amt || '0', 8); return s.approveAndSend(d.stock, a, d.market, marketAbi, 'depositWriter', [a]) }}
      />}
    />
  )
}

// -------------------------------------------------------------------- shared
function Layout({ chart, legend, readout, controls, ticket }) {
  return (
    <div className="desk-grid">
      <section className="board" aria-label="Payoff at settlement">
        <div className="legend">
          {legend.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}
          <span><i className="dash" />Holding the stock</span>
        </div>
        {chart}
        <p className="drag-hint">Drag across the chart to move the stock price at settlement.</p>
        <dl className="readout">
          {readout.map(([k, v, tone]) => <div key={k} className={tone ? 'tone-' + tone : ''}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <div className="controls">{controls}</div>
      </section>
      {ticket}
    </div>
  )
}

function Slider({ label, value, min, max, step, fmt, onChange, hint }) {
  return (
    <label className="slider">
      <span className="slider-top"><span>{label}</span><b>{fmt(value)}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="slider-hint">{hint}</span>
    </label>
  )
}

function Ticket({ sym, sides, side, setSide, amount, setAmount, unit, usdValue, terms, greeks, notional, action, run }) {
  const { isConnected } = useAccount()
  const strata = useStrata()
  const [status, setStatus] = useState('')
  const dep = DEPLOYMENTS[sym]
  const live = Boolean(dep)
  const submit = async () => {
    try { setStatus('Confirm the approval, then the deposit, in your wallet'); await run(strata, dep); setStatus('Done. See it under Positions.') }
    catch (e) { setStatus(e.shortMessage || 'Transaction was not sent.') }
  }
  return (
    <section className="ticket" aria-label="Order ticket">
      {sides && (
        <div className="seg" role="group" aria-label="Side">
          {sides.map(([id, label]) => <button key={id} className={side === id ? 'on' : ''} onClick={() => setSide(id)} aria-pressed={side === id}>{label}</button>)}
        </div>
      )}
      <label className="amount">
        <span>Amount</span>
        <span className="amount-field">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
          <em>{unit}</em>
        </span>
        <small>{usd(usdValue)}</small>
      </label>
      <dl className="terms">{terms.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {greeks && (
        <div className="greeks">
          <h3>Position Greeks on {usd(notional)}</h3>
          <dl>
            <div><dt>Delta</dt><dd>{usd(greeks.delta * notional)}</dd></div>
            <div><dt>Gamma</dt><dd>{(greeks.gamma).toFixed(2)}</dd></div>
            <div><dt>Vega</dt><dd>{usd(greeks.vega * notional)}</dd></div>
            <div><dt>Theta / day</dt><dd>{usd(greeks.theta * notional)}</dd></div>
          </dl>
        </div>
      )}
      <button className="go" disabled={!isConnected || !live} onClick={submit}>
        {!isConnected ? 'Connect a wallet to continue' : !live ? `${tick(sym)} vault is not live yet` : action}
      </button>
      {status && <p className="status" role="status">{status}</p>}
      <p className="fine">Fully collateralized and settled by Chainlink. Experimental, unaudited, not available to US persons.</p>
    </section>
  )
}

function Wallet() {
  const { address, isConnected } = useAccount()
  const { connect, connectors } = useConnect()
  const { disconnect } = useDisconnect()
  if (isConnected) return <button className="wallet" onClick={() => disconnect()}>{address.slice(0, 6)}…{address.slice(-4)}</button>
  return <button className="wallet" onClick={() => connect({ connector: connectors[0] })}>Sign in with Base</button>
}
