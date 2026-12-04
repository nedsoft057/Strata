import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from strata_math import *
r = np.linspace(0.4, 1.6, 400); month = 30/365
plt.rcParams.update({"font.family":"DejaVu Sans","font.size":10,"axes.spines.top":False,"axes.spines.right":False})
fig, ax = plt.subplots(1,3, figsize=(13,3.8))
s,j,D = tranche_payout(600,400,r,month)
ax[0].plot(r-1, s/600-1, color="#2563eb", lw=2, label="Senior (60%)")
ax[0].plot(r-1, j/400-1, color="#ea580c", lw=2, label="Junior (40%)")
ax[0].plot(r-1, r-1, color="#94a3b8", lw=1, ls="--", label="Holding stock")
ax[0].set_title("Tranche vault, 30d"); ax[0].legend(frameon=False)
sig,c,p = note_terms(0.95,1.05,0.5,month,0.5)
b,w,pr,v,q = note_payout(1000,0.95,1.05,p,r)
ax[1].plot(r-1,b/1000-1,color="#2563eb",lw=2,label=f"Note: 95% floor, {p:.0%} upside >+5%")
ax[1].plot(r-1,r-1,color="#94a3b8",lw=1,ls="--",label="Holding stock")
ax[1].set_title("Protected note, 30d"); ax[1].legend(frameon=False)
prem = bs_call(1.05, implied_vol(0.5,0.6), 7/365)*(1-FEE)
wk = np.linspace(0.85,1.15,400)
ax[2].plot(wk-1, np.minimum(wk,1.05)+prem-1, color="#16a34a", lw=2, label=f"Yield writer ({prem:.2%}/wk premium)")
ax[2].plot(wk-1, wk-1, color="#94a3b8", lw=1, ls="--", label="Holding stock")
ax[2].set_title("Autocall yield, 1 week (fully utilized)"); ax[2].legend(frameon=False)
for a in ax:
    a.axhline(0,color="#e2e8f0",lw=1); a.axvline(0,color="#e2e8f0",lw=1)
    a.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0)); a.yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
    a.set_xlabel("Stock move")
ax[0].set_ylabel("Return")
plt.tight_layout(); plt.savefig("payoffs.png", dpi=160)
