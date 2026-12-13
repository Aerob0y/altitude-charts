// Pure buy-or-rent calculations. Rates and percentages are stored as fractions.
(function (root) {
  "use strict";

  const defaults = Object.freeze({
    mode: "owner", place: "New Zealand", dwelling: "all", bedrooms: "all",
    price: 800000, rent: 600, years: 10, deposit: .20, buy_cost: .005,
    sell_cost: .035, term: 30, rate_1: .061, fixed_years: 2, rate_2: .061,
    rates: .004, insurance: .0025, maintenance: .01, inflation: .02,
    price_growth: .04, rent_growth: .03, alt_return: .065, alt_tax: .28,
    vacancy: 2, management: .08, tax_rate: .33, deductible: 1, invest_share: 1
  });

  const numeric_inputs = Object.freeze([
    "price", "rent", "years", "deposit", "buy_cost", "sell_cost", "term",
    "rate_1", "fixed_years", "rate_2", "rates", "insurance", "maintenance",
    "inflation", "price_growth", "rent_growth", "alt_return", "alt_tax",
    "vacancy", "management", "tax_rate", "deductible", "invest_share"
  ]);

  function validate(values) {
    const errors = {};
    if (!values || (values.mode !== "owner" && values.mode !== "investor")) {
      errors.mode = "Choose owner-occupier or investor.";
    }
    for (const key of numeric_inputs) {
      if (typeof values?.[key] !== "number" || !Number.isFinite(values[key])) {
        errors[key] = "Enter a number.";
      }
    }
    const non_negative = ["price", "rent", "buy_cost", "sell_cost", "term", "rate_1", "fixed_years", "rate_2", "rates", "insurance", "maintenance", "alt_return", "alt_tax", "vacancy", "management", "tax_rate", "deductible"];
    for (const key of non_negative) {
      if (!errors[key] && values[key] < 0) errors[key] = "Use zero or more.";
    }
    if (!errors.price && values.price <= 0) errors.price = "Use more than zero.";
    if (!errors.rent && values.rent < 0) errors.rent = "Use zero or more.";
    if (!errors.years && (!Number.isInteger(values.years) || values.years < 1 || values.years > 40)) errors.years = "Use 1 to 40 years.";
    if (!errors.term && (!Number.isInteger(values.term) || values.term < 1)) errors.term = "Use at least one year.";
    if (!errors.fixed_years && (!Number.isInteger(values.fixed_years) || values.fixed_years > 10)) errors.fixed_years = "Use 0 to 10 years.";
    for (const key of ["deposit", "buy_cost", "sell_cost", "alt_tax", "management", "tax_rate", "deductible", "invest_share"]) {
      if (!errors[key] && values[key] > 1) errors[key] = "Use 0 to 100%.";
    }
    if (!errors.vacancy && values.vacancy > 52) errors.vacancy = "Use 0 to 52 weeks.";
    return errors;
  }

  function payment(balance, rate, remaining_years) {
    if (balance <= 0 || remaining_years <= 0) return 0;
    if (rate === 0) return balance / remaining_years;
    return balance * rate / (1 - Math.pow(1 + rate, -remaining_years));
  }

  function run(values) {
    const errors = validate(values);
    if (Object.keys(errors).length) return {errors, message: "Enter valid numbers to see the result.", rows: [], result: null};
    const v = {...defaults, ...values};
    const alternative_return = v.alt_return * (1 - v.alt_tax);
    let balance = v.price * (1 - v.deposit);
    let other_portfolio = v.price * (v.deposit + v.buy_cost);
    let buyer_portfolio = 0;
    const rows = [];
    for (let year = 1; year <= v.years; year += 1) {
      const mortgage_rate = year <= v.fixed_years ? v.rate_1 : v.rate_2;
      const remaining_years = v.term - year + 1;
      const pay = payment(balance, mortgage_rate, remaining_years);
      const interest = balance > 0 && remaining_years > 0 ? balance * mortgage_rate : 0;
      balance = Math.max(0, balance + interest - pay);
      const costs = (v.rates + v.insurance + v.maintenance) * v.price * Math.pow(1 + v.inflation, year - 1);
      const rent = 52 * v.rent * Math.pow(1 + v.rent_growth, year - 1);
      let gross = 0;
      let management = 0;
      let tax = 0;
      let buy_out;
      let other_out;
      if (v.mode === "investor") {
        gross = rent * (1 - v.vacancy / 52);
        management = v.management * gross;
        tax = v.tax_rate * (gross - management - costs - v.deductible * interest);
        buy_out = pay + costs + management + tax - gross;
        other_out = 0;
      } else {
        buy_out = pay + costs;
        other_out = rent;
      }
      const difference = buy_out - other_out;
      other_portfolio = other_portfolio * (1 + alternative_return) + v.invest_share * Math.max(difference, 0);
      buyer_portfolio = buyer_portfolio * (1 + alternative_return) + v.invest_share * Math.max(-difference, 0);
      rows.push({year, rate: mortgage_rate, pay, int: interest, B: balance, costs, rent, gross, management, tax, buy_out, other_out, diff: difference, Q: other_portfolio, H: buyer_portfolio});
    }
    const sale_price = v.price * Math.pow(1 + v.price_growth, v.years);
    const buyer_nominal = sale_price * (1 - v.sell_cost) - balance + buyer_portfolio;
    const other_nominal = other_portfolio;
    const deflator = Math.pow(1 + v.inflation, v.years);
    return {
      errors: {}, message: "", rows,
      result: {
        buyer_nominal, other_nominal, buyer_today: buyer_nominal / deflator,
        other_today: other_nominal / deflator, loan_left: balance, sale_price,
        buyer_portfolio, other_portfolio
      }
    };
  }

  function breakeven(values) {
    if (Object.keys(validate(values)).length) return null;
    const difference_at = growth => {
      const result = run({...values, price_growth: growth}).result;
      return result.buyer_nominal - result.other_nominal;
    };
    const low_value = difference_at(-.1);
    const high_value = difference_at(.2);
    if (low_value > 0) return {status: "below", label: "below -10%", growth: null};
    if (high_value < 0) return {status: "above", label: "above 20%", growth: null};
    let low = -.1;
    let high = .2;
    while ((high - low) * 100 > .0001) {
      const middle = (low + high) / 2;
      if (difference_at(middle) >= 0) high = middle;
      else low = middle;
    }
    const growth = (low + high) / 2;
    return {status: "found", label: null, growth};
  }

  function annual_average(rows, key) {
    if (new Set(rows.map(row => row.quarter)).size !== 4) return null;
    const values = rows.map(row => row[key]).filter(value => Number.isFinite(value));
    return values.length === 4 ? values.reduce((total, value) => total + value, 0) / 4 : null;
  }

  function rent_key(values) {
    if (values.bedrooms && values.bedrooms !== "all") return `rent_bed${values.bedrooms === "5+" ? "5plus" : values.bedrooms}`;
    if (values.dwelling && values.dwelling !== "all") return `rent_${values.dwelling}`;
    return "rent";
  }

  // Make the annual actuals used by a historical replay. Every observation
  // must have all four quarters, so a partial current year is never included.
  function backtest_history(values, history, districts, options = {}) {
    const start_year = Number(options.start_year ?? values.start_year);
    const rate_type = options.rate_type ?? values.rate_type ?? "floating";
    const alternative_type = options.alternative_type ?? values.alternative_type ?? "slider";
    const price_rows = districts?.quarterly;
    const history_rows = history?.yearly;
    if (!Number.isInteger(start_year) || !Array.isArray(price_rows) || !Array.isArray(history_rows)) {
      return {errors: {history: "Choose a start year with complete data."}, message: "Choose a start year with complete data.", values: null, years: []};
    }
    const by_year = new Map();
    for (const row of price_rows) {
      if (row.area !== values.place || typeof row.quarter !== "string") continue;
      const year = Number(row.quarter.slice(0, 4));
      if (!Number.isInteger(year)) continue;
      if (!by_year.has(year)) by_year.set(year, []);
      by_year.get(year).push(row);
    }
    const national = new Map(history_rows.map(row => [row.year, row]));
    const latest_cpi = history_rows.map(row => row.cpi_all_groups).filter(Number.isFinite).at(-1);
    const years = [];
    const selected_rent = rent_key(values);
    for (let year = start_year; year < start_year + values.years; year += 1) {
      const place_rows = by_year.get(year) || [];
      const national_row = national.get(year);
      const refix_year = start_year + Math.floor((year - start_year) / 2) * 2;
      const refix_row = national.get(refix_year);
      const mortgage_rate = rate_type === "fixed_2y" && Number.isFinite(refix_row?.fixed_2y_rate) ? refix_row.fixed_2y_rate : national_row?.floating_rate;
      const inflation_level = national_row?.cpi_all_groups;
      const hpi = annual_average(place_rows, "hpi");
      const rent = annual_average(place_rows, selected_rent) ?? annual_average(place_rows, "rent");
      if (!national_row || !Number.isFinite(mortgage_rate) || !Number.isFinite(inflation_level) || !Number.isFinite(hpi) || !Number.isFinite(rent)) {
        return {errors: {history: "Choose a period with complete yearly data."}, message: "Choose a period with complete yearly data.", values: null, years: []};
      }
      const previous = year === start_year ? null : years[years.length - 1];
      const alternative_return = alternative_type === "term_deposit" ? national_row.term_deposit_6m_rate : values.alt_return;
      if (!Number.isFinite(alternative_return)) {
        return {errors: {history: "Choose a period with complete yearly data."}, message: "Choose a period with complete yearly data.", values: null, years: []};
      }
      years.push({
        calendar_year: year,
        mortgage_rate,
        inflation: previous ? inflation_level / previous.cpi - 1 : 0,
        price_growth: previous ? hpi / previous.hpi - 1 : 0,
        rent_growth: previous ? rent / previous.rent - 1 : 0,
        alternative_return,
        cpi: inflation_level,
        latest_cpi,
        hpi,
        rent
      });
    }
    const first = years[0];
    const price = annual_average(by_year.get(start_year) || [], "price");
    if (!Number.isFinite(price)) return {errors: {history: "Choose a period with a starting house price."}, message: "Choose a period with a starting house price.", values: null, years: []};
    return {errors: {}, message: "", values: {...values, price, rent: first.rent}, years};
  }

  // Each history item supplies a year's growth, inflation and mortgage rate.
  // Pass parsed history.json and districts.json to replay a place automatically.
  function backtest(values, source, districts, options) {
    if (!Array.isArray(source)) {
      const prepared = backtest_history(values, source, districts, options);
      if (Object.keys(prepared.errors).length) return {...prepared, rows: [], result: null};
      const output = backtest(prepared.values, prepared.years);
      return {...output, values: prepared.values, years: prepared.years};
    }
    const years = source;
    if (!Array.isArray(years) || !years.length) return {errors: {history: "Choose a complete history."}, message: "Choose a complete history.", rows: [], result: null};
    const errors = validate({...values, years: 1});
    for (const actual of years) {
      for (const key of ["mortgage_rate", "inflation", "price_growth", "rent_growth"]) {
        if (typeof actual?.[key] !== "number" || !Number.isFinite(actual[key])) errors.history = "Choose complete yearly data.";
      }
    }
    if (Object.keys(errors).length) return {errors, message: "Enter valid numbers and choose complete yearly data.", rows: [], result: null};
    const v = {...defaults, ...values};
    let balance = v.price * (1 - v.deposit);
    let other_portfolio = v.price * (v.deposit + v.buy_cost);
    let buyer_portfolio = 0;
    let price_factor = 1;
    let rent_factor = 1;
    let inflation_factor = 1;
    const latest_cpi = years.map(actual => actual.latest_cpi ?? actual.cpi).filter(Number.isFinite).at(-1);
    const rows = [];
    for (let index = 0; index < years.length; index += 1) {
      const year = index + 1;
      const actual = years[index];
      const remaining_years = v.term - year + 1;
      const mortgage_rate = actual.mortgage_rate;
      const pay = payment(balance, mortgage_rate, remaining_years);
      const interest = balance > 0 && remaining_years > 0 ? balance * mortgage_rate : 0;
      balance = Math.max(0, balance + interest - pay);
      const costs = (v.rates + v.insurance + v.maintenance) * v.price * inflation_factor;
      const rent = 52 * v.rent * rent_factor;
      let gross = 0;
      let management = 0;
      let tax = 0;
      let buy_out;
      let other_out;
      if (v.mode === "investor") {
        gross = rent * (1 - v.vacancy / 52);
        management = v.management * gross;
        tax = v.tax_rate * (gross - management - costs - v.deductible * interest);
        buy_out = pay + costs + management + tax - gross;
        other_out = 0;
      } else {
        buy_out = pay + costs;
        other_out = rent;
      }
      const alternative_return = (Number.isFinite(actual.alternative_return) ? actual.alternative_return : v.alt_return) * (1 - v.alt_tax);
      const difference = buy_out - other_out;
      other_portfolio = other_portfolio * (1 + alternative_return) + v.invest_share * Math.max(difference, 0);
      buyer_portfolio = buyer_portfolio * (1 + alternative_return) + v.invest_share * Math.max(-difference, 0);
      price_factor *= 1 + actual.price_growth;
      rent_factor *= 1 + actual.rent_growth;
      inflation_factor *= 1 + actual.inflation;
      const cpi = Number.isFinite(actual.cpi) ? actual.cpi : null;
      const today_multiplier = Number.isFinite(latest_cpi) && cpi ? latest_cpi / cpi : 1 / inflation_factor;
      const buyer_nominal = v.price * price_factor * (1 - v.sell_cost) - balance + buyer_portfolio;
      rows.push({year, rate: mortgage_rate, pay, int: interest, B: balance, costs, rent, gross, management, tax, buy_out, other_out, diff: difference, Q: other_portfolio, H: buyer_portfolio, buyer_today: buyer_nominal * today_multiplier, other_today: other_portfolio * today_multiplier});
    }
    const sale_price = v.price * price_factor;
    const buyer_nominal = sale_price * (1 - v.sell_cost) - balance + buyer_portfolio;
    const other_nominal = other_portfolio;
    const end_cpi = years.at(-1)?.cpi;
    const today_multiplier = Number.isFinite(latest_cpi) && Number.isFinite(end_cpi) ? latest_cpi / end_cpi : 1 / inflation_factor;
    return {errors: {}, message: "", rows, result: {buyer_nominal, other_nominal, buyer_today: buyer_nominal * today_multiplier, other_today: other_nominal * today_multiplier, loan_left: balance, sale_price, buyer_portfolio, other_portfolio}};
  }

  function history_range(values, history, districts, options = {}) {
    const years = [...new Set((districts?.quarterly || [])
      .filter(row => row.area === values.place && typeof row.quarter === "string")
      .map(row => Number(row.quarter.slice(0, 4)))
      .filter(year => Number.isInteger(year) && year >= (options.min_start_year ?? -Infinity)))].sort((a, b) => a - b);
    const observations = [];
    for (const start_year of years) {
      const output = backtest(values, history, districts, {...options, start_year});
      if (!output.result) continue;
      observations.push({start_year, gap: output.result.buyer_today - output.result.other_today});
    }
    const gaps = observations.map(row => row.gap).sort((a, b) => a - b);
    const middle = gaps.length ? (gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2) : null;
    const best = observations.length ? observations.reduce((a, b) => a.gap >= b.gap ? a : b) : null;
    const worst = observations.length ? observations.reduce((a, b) => a.gap <= b.gap ? a : b) : null;
    return {observations, wins: observations.filter(row => row.gap > 0).length, median: middle, best, worst};
  }

  function to_csv(values, output = run(values)) {
    const escape = value => /[",\r\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value);
    const lines = [["Buy or rent inputs"], ...Object.entries(values).map(([key, value]) => [key, value]), [], ["year", "rate", "pay", "int", "B", "costs", "rent", "gross", "management", "tax", "buy_out", "other_out", "diff", "Q", "H"], ...output.rows.map(row => [row.year, row.rate, row.pay, row.int, row.B, row.costs, row.rent, row.gross, row.management, row.tax, row.buy_out, row.other_out, row.diff, row.Q, row.H])];
    return lines.map(line => line.map(escape).join(",")).join("\r\n") + "\r\n";
  }

  const api = {defaults, validate, run, breakeven, backtest_history, backtest, history_range, to_csv};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AltitudeBuyOrRent = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
