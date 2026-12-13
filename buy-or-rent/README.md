# Buy or rent calculator

This browser-only calculator compares buying with renting and investing the
difference. It uses local default sale prices and bond rents by district or
Auckland local board. The price applies to all dwelling types; rent changes
with the selected dwelling type and bedrooms where data are available.

`calc.js` contains the pure yearly cash-flow model. `ui.js` reads the housing
defaults, renders the form and inline SVG chart, and makes the CSV download.
The page sends no inputs anywhere and stores nothing in the browser.

The buyer's end wealth is sale proceeds less selling costs and loan balance,
plus any invested annual savings. The alternative portfolio starts with the
buyer's deposit and buying costs, then receives whichever annual cash-flow
difference is cheaper. Both are shown in today's dollars using the inflation
assumption. See `docs/tasks/E17-buy-or-rent-calculator.md` for the full model.

Check the calculation and publication build with:

```powershell
node dev/check_buy_or_rent.cjs
$env:RENV_CONFIG_AUTOLOADER_ENABLED = "FALSE"
Rscript --no-init-file dev/check_publish_all.R
Rscript --no-init-file dev/check_all.R
```

The forward page uses `districts.json`. `history.json` is copied beside it now
for the E17d backtest mode; this page does not yet read it.
