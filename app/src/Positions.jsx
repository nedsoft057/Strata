import { useCallback, useEffect, useState } from 'react'
import { useAccount } from 'wagmi'
import { DEPLOYMENTS, stocks, vaultClient, trancheAbi, marketAbi, feedAbi } from './chain.js'
import { useStrata } from './useStrata.js'
import { trancheCoupon } from './math.js'

const tick = (s) => s.replace(/c$/, '')
const usd = (x) => x.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const num = (x, d = 4) => x.toLocaleString('en-US', { maximumFractionDigits: d })
const when = (t) => new Date(t * 1000).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const LOOKBACK = 8 // epochs scanned per vault
const left = (t, now) => {
  const s = Math.max(0, t - now), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m}m left`
}

const read = (address, abi, functionName, args = []) => vaultClient.readContract({ address, abi, functionName, args })

/** Every position the wallet holds across all live vaults, with what it is worth and what it can do. */
async function loadPositions(user) {
  const rows = []
  const now = Number((await vaultClient.getBlock()).timestamp)
  for (const [sym, d] of Object.entries(DEPLOYMENTS)) {
    const dec = 10 ** (stocks.find((s) => s.symbol === sym)?.decimals ?? 8)
    const [trCur, mkCur, noteIds, round] = await Promise.all([
      read(d.tranche, trancheAbi, 'currentEpoch'),
      read(d.market, marketAbi, 'currentEpoch'),
      read(d.market, marketAbi, 'notesOf', [user]),
      read(d.feed, feedAbi, 'latestRoundData'),
    ])
    const spot = Number(round[1]) / 1e8
    const tok = (x) => Number(x) / dec

    // ---- tranches
    for (let e = Math.max(0, Number(trCur) - LOOKBACK); e <= Number(trCur); e++) {
      const [ep, sBal, jBal] = await Promise.all([
        read(d.tranche, trancheAbi, 'epochs', [BigInt(e)]),
        read(d.tranche, trancheAbi, 'balanceOf', [user, BigInt(e * 2)]),
        read(d.tranche, trancheAbi, 'balanceOf', [user, BigInt(e * 2 + 1)]),
      ])
      const [senior, junior, p0, , coupon, seniorOut, start, expiry, settled] = ep
      for (const [isSenior, bal] of [[true, sBal], [false, jBal]]) {
        if (bal === 0n) continue
        const total = senior + junior
        let out, status, actions = []
        if (settled) {
          out = isSenior ? Number(bal) * Number(seniorOut) / Number(senior)
                         : Number(bal) * Number(total - seniorOut) / Number(junior)
          status = 'Settled, ready to redeem'
          actions = [{ label: 'Redeem', run: (s) => s.send(d.tranche, trancheAbi, 'redeem', [BigInt(e), isSenior, bal]) }]
        } else if (start === 0n) {
          out = Number(bal)
          status = 'Waiting for the week to start'
          actions = [{ label: 'Withdraw', run: (s) => s.send(d.tranche, trancheAbi, 'withdraw', [isSenior, bal]) }]
        } else {
          // estimate at today's price with the same waterfall the contract uses
          const tau = Number(expiry - start) / (365 * 86400)
          const claim = Number(senior) * (Number(p0) / 1e18) / spot * (1 + Number(coupon) / 1e18 * tau)
          const sOut = Math.min(claim, Number(total))
          out = isSenior ? Number(bal) * sOut / Number(senior) : Number(bal) * (Number(total) - sOut) / Number(junior)
          status = now < Number(expiry) ? `Live, settles ${when(Number(expiry))}` : 'Expired, settling soon'
        }
        // where the senior claim meets the vault value: senior's distance to loss, junior's wipe-out point
        const u = Number(senior) / Number(total)
        const c = start === 0n ? trancheCoupon(Math.min(u, 0.75)) : Number(coupon) / 1e18
        const days = start === 0n ? 7 : Number(expiry - start) / 86400
        const breakDrop = 1 - u * (1 + c * days / 365)
        const detail = isSenior
          ? `${(c * 100).toFixed(2)}% APR. Safe unless ${tick(sym)} drops more than ${(breakDrop * 100).toFixed(1)}%${start === 0n ? ' (rate locks at start)' : ''}.`
          : senior === 0n ? 'No senior deposits yet this week, so no leverage so far.'
          : `${(1 / (1 - u)).toFixed(2)}x long ${tick(sym)}. Goes to zero if ${tick(sym)} drops ${(breakDrop * 100).toFixed(1)}%.`
        rows.push({
          key: `t-${sym}-${e}-${isSenior}`, product: 'Tranches', sym, detail,
          title: `${tick(sym)} ${isSenior ? 'senior' : 'junior'}, week ${e + 1}`,
          deposited: `${num(tok(bal))} ${tick(sym)}`,
          worth: tok(out) * spot, worthNote: settled ? 'final' : start === 0n ? '' : 'if it settled now',
          status, actions,
        })
      }
    }

    // ---- autocall yield (writer side)
    for (let e = Math.max(0, Number(mkCur) - LOOKBACK); e <= Number(mkCur); e++) {
      const [ep, dep] = await Promise.all([
        read(d.market, marketAbi, 'epochs', [BigInt(e)]),
        read(d.market, marketAbi, 'writerDeposit', [BigInt(e), user]),
      ])
      if (dep === 0n) continue
      const [writerTokens, , premium, paidTokens, , , start, expiry, settled, finalized] = ep
      const share = Number(dep) / Number(writerTokens)
      const prem = Number(premium) * share / 1e6
      let worth, status, actions = []
      if (start === 0n) {
        worth = tok(dep) * spot
        status = 'Waiting for the week to start'
        actions = [{ label: 'Withdraw', run: (s) => s.send(d.market, marketAbi, 'withdrawWriter', [dep]) }]
      } else if (!settled) {
        worth = tok(dep) * spot + prem
        status = now < Number(expiry) ? `Live, settles ${when(Number(expiry))}` : 'Expired, settling soon'
      } else {
        const called = await read(d.market, marketAbi, 'isAutocalled', [BigInt(e)])
        const tokensOut = finalized ? Number(dep) * Number(writerTokens - paidTokens) / Number(writerTokens) : Number(dep)
        worth = tok(tokensOut) * spot + prem
        if (!finalized) {
          status = 'Settled, notes still being counted'
          actions = [{ label: 'Finish settlement', run: (s) => s.send(d.market, marketAbi, 'processNotes', [BigInt(e), 200n]) }]
        } else {
          status = called ? 'Autocalled, ready to claim' : 'Settled, ready to claim'
          actions = [{ label: 'Claim', run: (s) => s.send(d.market, marketAbi, 'claimWriter', [BigInt(e), false]) }]
          if (!called) actions.push({ label: 'Claim and roll', run: (s) => s.send(d.market, marketAbi, 'claimWriter', [BigInt(e), true]) })
        }
      }
      rows.push({
        detail: start !== 0n && !settled ? `${left(Number(expiry), now)}. Exits automatically if ${tick(sym)} closes the week up 5% or more.` : '',
        key: `w-${sym}-${e}`, product: 'Autocall yield', sym,
        title: `${tick(sym)} yield, week ${e + 1}`,
        deposited: `${num(tok(dep))} ${tick(sym)}`,
        worth, worthNote: prem > 0 ? `incl. ${usd(prem)} premium` : '',
        status, actions,
      })
    }

    // ---- protected notes
    for (const id of noteIds) {
      const n = await read(d.market, marketAbi, 'notes', [id])
      const [epoch, floor, tokens, strike, deposit] = n
      const ep = await read(d.market, marketAbi, 'epochs', [epoch])
      const settled = ep[8]
      let worth, status, actions = []
      if (settled) {
        const [uOut, tOut] = await read(d.market, marketAbi, 'notePayout', [id])
        worth = Number(uOut) / 1e6 + tok(tOut) * spot
        status = 'Settled, ready to claim'
        actions = [{ label: 'Claim', run: (s) => s.send(d.market, marketAbi, 'claimNote', [id]) }]
      } else {
        const k = Number(strike) / 1e18
        worth = Number(floor) / 1e6 + tok(tokens) * Math.max(0, spot - k)
        status = `Live, settles ${when(Number(ep[7]))}`
      }
      rows.push({
        detail: `Floor ${(Number(floor) / Number(deposit) * 100).toFixed(0)}%. Earns ${usd(tok(tokens))} for every $1 ${tick(sym)} settles above the strike.${settled ? '' : ' ' + left(Number(ep[7]), now) + '.'}`,
        key: `n-${sym}-${id}`, product: 'Protected note', sym,
        title: `${tick(sym)} note #${id}, strike ${usd(Number(strike) / 1e18)}`,
        deposited: usd(Number(deposit) / 1e6),
        worth, worthNote: `floor ${usd(Number(floor) / 1e6)}`,
        status, actions,
      })
    }
  }
  return rows
}

export default function Positions({ onTrade }) {
  const { address, isConnected } = useAccount()
  const strata = useStrata()
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const live = Object.keys(DEPLOYMENTS).length > 0

  const refresh = useCallback(() => {
    if (!address || !live) return
    loadPositions(address).then(setRows).catch((e) => { setRows([]); setMsg(`Could not load positions: ${e.shortMessage || e.message}`) })
  }, [address, live])
  useEffect(() => { setRows(null); refresh() }, [refresh])

  const act = async (row, a) => {
    setBusy(row.key + a.label); setMsg('Confirm in your wallet')
    try { await a.run(strata); setMsg(`${a.label} done for ${row.title}.`); refresh() }
    catch (e) { setMsg(e.shortMessage || e.message || 'Transaction was not sent.') }
    finally { setBusy('') }
  }

  if (!live) return <Empty title="No vaults are live yet" body="Positions show up here once the Strata vaults are deployed and you make a deposit." onTrade={onTrade} />
  if (!isConnected) return <Empty title="Sign in to see your positions" body="Use the Sign in with Base button at the top right." />
  if (rows === null) return <p className="pos-loading">Reading your positions from the vaults…</p>
  if (rows.length === 0) return <Empty title="You have no positions yet" body="Pick a stock and a product, then deposit. Your positions will show up here." onTrade={onTrade} />

  const total = rows.reduce((a, r) => a + r.worth, 0)
  const ready = rows.filter((r) => r.actions.length && !r.status.startsWith('Waiting')).length
  return (
    <div className="positions">
      <div className="pos-head">
        <div>
          <h1 className="desk-title">Positions</h1>
          <p className="desk-sub">{rows.length} open, worth about {usd(total)}{ready ? `. ${ready} ready to collect.` : '.'}</p>
        </div>
        <button className="wallet" onClick={refresh}>Refresh</button>
      </div>
      {msg && <p className="status pos-msg" role="status">{msg}</p>}
      {['Tranches', 'Protected note', 'Autocall yield'].map((p) => {
        const list = rows.filter((r) => r.product === p)
        if (!list.length) return null
        return (
          <section key={p} className="pos-group" aria-label={p}>
            <h2 className="pos-group-title">{p}</h2>
            <div className="pos-table" role="table">
              <div className="pos-row pos-cols" role="row">
                <span role="columnheader">Position</span><span role="columnheader">Deposited</span>
                <span role="columnheader">Worth</span><span role="columnheader">Status</span><span role="columnheader" />
              </div>
              {list.map((r) => (
                <div key={r.key} className="pos-row" role="row">
                  <span className="pos-title" role="cell">{r.title}{r.detail && <small>{r.detail}</small>}</span>
                  <span role="cell" data-label="Deposited">{r.deposited}</span>
                  <span role="cell" data-label="Worth" className="pos-worth">{usd(r.worth)}{r.worthNote && <small>{r.worthNote}</small>}</span>
                  <span role="cell" className="pos-status">{r.status}</span>
                  <span role="cell" className="pos-actions">
                    {r.actions.map((a) => (
                      <button key={a.label} className={a.label.startsWith('Claim and') || a.label === 'Withdraw' ? 'pos-btn ghost' : 'pos-btn'}
                        disabled={Boolean(busy)} onClick={() => act(r, a)}>
                        {busy === r.key + a.label ? 'Sending…' : a.label}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function Empty({ title, body, onTrade }) {
  return (
    <div className="pos-empty">
      <h1 className="desk-title">{title}</h1>
      <p className="desk-sub">{body}</p>
      {onTrade && <button className="go" onClick={onTrade}>Go to trading</button>}
    </div>
  )
}
