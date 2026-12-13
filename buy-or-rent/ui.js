(function () {
  "use strict";
  const C = AltitudeBuyOrRent,
    form = document.getElementById("calculator"),
    $ = (id) => document.getElementById(id);
  const percentages = new Set([
    "deposit",
    "buy_cost",
    "sell_cost",
    "rate_1",
    "rate_2",
    "rates",
    "insurance",
    "maintenance",
    "inflation",
    "price_growth",
    "rent_growth",
    "alt_return",
    "alt_tax",
    "invest_share",
    "management",
    "tax_rate",
    "deductible",
  ]);
  const groups = {
    mortgage: [
      ["deposit", "Deposit", "%"],
      ["buy_cost", "Buying costs", "%"],
      ["sell_cost", "Selling costs", "%"],
      ["term", "Mortgage term (years)", ""],
      ["rate_1", "First mortgage rate", "%"],
      ["fixed_years", "First fixed period (years)", ""],
      ["rate_2", "Mortgage rate after that", "%"],
    ],
    costs: [
      ["rates", "Council rates", "%"],
      ["insurance", "Insurance", "%"],
      ["maintenance", "Maintenance", "%"],
    ],
    growth: [
      ["inflation", "Inflation", "%"],
      ["price_growth", "House price growth", "%"],
      ["rent_growth", "Rent growth", "%"],
      ["alt_return", "Alternative return before tax", "%"],
      ["alt_tax", "Tax on alternative", "%"],
      ["invest_share", "Share of spare cash invested", "%"],
    ],
    investor: [
      ["vacancy", "Vacancy (weeks a year)", ""],
      ["management", "Property management", "%"],
      ["tax_rate", "Marginal tax rate", "%"],
      ["deductible", "Interest deductible", "%"],
    ],
  };
  let districts,
    history,
    view = "forward",
    deposit_changed = false,
    forward_price_rent = null;
  const number = (value) => (value === "" ? NaN : Number(value));
  const money = (value) =>
    new Intl.NumberFormat("en-NZ", {
      style: "currency",
      currency: "NZD",
      maximumFractionDigits: 0,
    }).format(value);
  const percent = (value) => `${(value * 100).toFixed(2)}%`;
  const money_tick = (value) => {
    const sign = value < 0 ? "−" : "";
    const amount = Math.abs(value);
    if (amount >= 1000000) return `${sign}$${Number((amount / 1000000).toFixed(1))}m`;
    if (amount >= 1000) return `${sign}$${Number((amount / 1000).toFixed(1))}k`;
    return `${sign}$${Math.round(amount)}`;
  };
  const money_100 = (value) => {
    const rounded = Math.round(Math.abs(value) / 100) * 100;
    return `${value < 0 && rounded ? "−" : ""}${money(rounded)}`;
  };
  const tick_step = (span) => {
    const size = Math.max(span / 4, 1);
    const power = Math.pow(10, Math.floor(Math.log10(size)));
    const scaled = size / power;
    return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
  };
  const set = (key, value) => {
    const input = form.elements[key];
    if (!input) return;
    input.value = !Number.isFinite(value)
      ? ""
      : key === "price" || key === "rent"
        ? Math.round(value)
        : percentages.has(key)
          ? String(Number((value * 100).toFixed(6)))
          : value;
  };
  function add_fields() {
    Object.entries(groups).forEach(([group, rows]) =>
      rows.forEach(([key, label, suffix]) => {
        const node = document.createElement("label"),
          field = document.createElement("span"),
          input = document.createElement("input");
        node.append(label);
        field.className = "input-with-suffix";
        input.id = key;
        input.name = key;
        input.type = "number";
        input.inputMode = suffix ? "decimal" : "numeric";
        input.step =
          key.includes("years") || key === "term" || key === "vacancy"
            ? "1"
            : "any";
        input.min = "0";
        field.append(input);
        if (suffix) {
          const mark = document.createElement("span");
          mark.className = "suffix";
          mark.textContent = suffix;
          field.append(mark);
        }
        node.append(field);
        document.querySelector(`[data-group="${group}"]`).append(node);
      }),
    );
  }
  function values() {
    const result = { ...C.defaults, mode: form.dataset.mode || "owner" };
    new FormData(form).forEach((value, key) => {
      result[key] = [
        "place",
        "dwelling",
        "bedrooms",
        "rate_type",
        "alternative_type",
        "start_year",
      ].includes(key)
        ? value
        : number(value);
    });
    percentages.forEach((key) => {
      result[key] /= 100;
    });
    return result;
  }
  function latest(place, key) {
    return districts.quarterly
      .filter((row) => row.area === place && Number.isFinite(row[key]))
      .sort((a, b) => a.quarter.localeCompare(b.quarter))
      .at(-1)?.[key];
  }
  function defaults_for_place() {
    const current = values(),
      dwelling =
        current.dwelling === "all" ? "rent" : `rent_${current.dwelling}`,
      bed = current.bedrooms === "all" ? null : `rent_bed${current.bedrooms}`;
    set("price", latest(current.place, "price"));
    set(
      "rent",
      latest(current.place, bed) ??
        latest(current.place, dwelling) ??
        latest(current.place, "rent"),
    );
  }
  function card(label, amount, name, winner) {
    const node = document.createElement("div"),
      title = document.createElement("span"),
      value = document.createElement("strong");
    node.className = `card ${name}${winner ? " winner" : ""}`;
    title.textContent = label;
    value.textContent = money(amount);
    node.append(title, value);
    return node;
  }
  function draw(rows, current, historical) {
    const svg = $("chart"),
      initial = current.price * (current.deposit + current.buy_cost),
      loan = current.price * (1 - current.deposit),
      latest_cpi = history.yearly.map((row) => row.cpi_all_groups).filter(Number.isFinite).at(-1),
      start_cpi = history.yearly.find((row) => row.year === Number(form.elements.start_year.value))?.cpi_all_groups,
      year_zero_multiplier = historical ? latest_cpi / start_cpi : 1,
      points = [{
        x: 0,
        buyer: (current.price * (1 - current.sell_cost) - loan) * year_zero_multiplier,
        other: initial * year_zero_multiplier,
      }];
    rows.forEach((row) => {
      if (historical)
        points.push({
          x: row.year,
          buyer: row.buyer_today,
          other: row.other_today,
        });
      else {
        const divisor = Math.pow(1 + current.inflation, row.year),
          price = current.price * Math.pow(1 + current.price_growth, row.year);
        points.push({
          x: row.year,
          buyer: (price * (1 - current.sell_cost) - row.B + row.H) / divisor,
          other: row.Q / divisor,
        });
      }
    });
    const amounts = points.flatMap((point) => [point.buyer, point.other]),
      step = tick_step(Math.max(...amounts, 0) - Math.min(...amounts, 0)),
      lower = Math.floor(Math.min(...amounts, 0) / step) * step,
      upper = Math.ceil(Math.max(...amounts, 0) / step) * step || step,
      width = 760,
      height = 300,
      left = 66,
      right = 215,
      top = 20,
      bottom = 40,
      x = (year) =>
        left + ((width - left - right) * year) / Math.max(rows.length, 1),
      y = (value) => height - bottom - ((height - top - bottom) * (value - lower)) / (upper - lower),
      make = (tag, attrs, text) => {
        const node = document.createElementNS(
          "http://www.w3.org/2000/svg",
          tag,
        );
        Object.entries(attrs).forEach(([key, value]) =>
          node.setAttribute(key, value),
        );
        if (text) node.textContent = text;
        svg.append(node);
      };
    svg.replaceChildren();
    for (let index = 0; index <= Math.round((upper - lower) / step); index += 1) {
      const tick = lower + index * step;
      make("line", {
        x1: left,
        x2: width - right,
        y1: y(tick),
        y2: y(tick),
        class: tick === 0 ? "axis" : "grid",
      });
      make(
        "text",
        {
          x: left - 8,
          y: y(tick) + 4,
          "text-anchor": "end",
          class: "chart-tick",
        },
        money_tick(tick),
      );
    }
    make("line", {
      x1: left,
      x2: width - right,
      y1: height - bottom,
      y2: height - bottom,
      class: "axis",
    });
    const interval = rows.length <= 10 ? 1 : rows.length <= 20 ? 2 : 5;
    for (let year = 0; year <= rows.length; year += interval) {
      make("text", {
        x: x(year), y: height - 12, "text-anchor": "middle", class: "chart-tick",
      }, historical ? String(Number(form.elements.start_year.value) + year - 1) : String(year));
    }
    if (historical)
      make("text", {
        x: width - right + 24, y: height - 12, class: "chart-tick",
      }, "End of year");
    if (rows.length % interval !== 0) {
      make("text", {
        x: x(rows.length), y: height - 12, "text-anchor": "middle", class: "chart-tick",
      }, historical ? String(Number(form.elements.start_year.value) + rows.length - 1) : String(rows.length));
    }
    ["buyer", "other"].forEach((key) =>
      make("path", {
        d: `M ${points.map((point) => `${x(point.x)} ${y(point[key])}`).join(" L ")}`,
        class: key === "buyer" ? "line-buying" : "line-other",
      }),
    );
    const last = points.at(-1);
    make(
      "text",
      {
        x: width - right + 8,
        y: y(last.buyer) + 4,
        class: "chart-label",
        fill: "#0E6B6B",
      },
      "Buying",
    );
    make(
      "text",
      {
        x: width - right + 8,
        y: y(last.other) + 4,
        class: "chart-label",
        fill: "#12243D",
      },
      current.mode === "investor"
        ? "Investing instead"
        : "Renting and investing",
    );
  }
  function show_range(current) {
    const range = C.history_range(current, history, districts, {
        min_start_year: first_start_year(current.place),
        rate_type: current.rate_type,
        alternative_type: current.alternative_type,
      }),
      svg = $("range-chart"),
      rows = range.observations;
    $("range-copy").textContent =
      rows.length >= 5
        ? `Buying came out ahead in ${range.wins} of ${rows.length} ${current.years}-year periods since ${Math.min(...rows.map((row) => row.start_year))}. Median gap ${money_100(range.median)}; best ${range.best.start_year} (${money_100(range.best.gap)}) and worst ${range.worst.start_year} (${money_100(range.worst.gap)}).`
        : rows.length
          ? rows.map((row) => `${row.start_year}: ${money_100(row.gap)}`).join("; ")
          : "No complete periods for these choices.";
    svg.replaceChildren();
    if (!rows.length) return;
    const max = Math.max(...rows.map((row) => Math.abs(row.gap)), 1),
      step = tick_step(max * 2),
      limit = Math.ceil(max / step) * step,
      w = 760,
      h = 220,
      left = 66,
      right = 18,
      top = 18,
      bottom = 38,
      zero = (top + h - bottom) / 2,
      plot_height = h - top - bottom,
      bar = (w - left - right) / rows.length,
      make = (tag, attrs, label) => {
        const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
        if (label) node.textContent = label;
        svg.append(node);
        return node;
      };
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    for (let value = -limit; value <= limit; value += step) {
      const position = zero - (value / limit) * plot_height / 2;
      make("line", {
        x1: left, x2: w - right, y1: position, y2: position,
        class: value === 0 ? "axis" : "grid",
      });
      make("text", {
        x: left - 8, y: position + 4, "text-anchor": "end", class: "chart-tick",
      }, money_tick(value));
    }
    rows.forEach((row, index) => {
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect"),
        size = (Math.abs(row.gap) / limit) * plot_height / 2,
        title = document.createElementNS("http://www.w3.org/2000/svg", "title");
      rect.setAttribute("x", left + index * bar + 1);
      rect.setAttribute("width", Math.max(bar - 2, 1));
      rect.setAttribute("y", row.gap >= 0 ? zero - size : zero);
      rect.setAttribute("height", size);
      rect.setAttribute("fill", row.gap >= 0 ? "#0E6B6B" : "#12243D");
      title.textContent = `${row.start_year}: ${money_100(row.gap)}`;
      rect.append(title);
      svg.append(rect);
      if (row.start_year % 5 === 0) {
        make("text", {
          x: left + (index + 0.5) * bar,
          y: h - 12,
          "text-anchor": "middle",
          class: "chart-tick",
        }, String(row.start_year));
      }
    });
  }
  function render() {
    const current = values(),
      historical = view === "backtest",
      output = historical
        ? C.backtest(current, history, districts, {
            start_year: Number(current.start_year),
            rate_type: current.rate_type,
            alternative_type: current.alternative_type,
          })
        : C.run(current),
      cards = $("result-cards");
    $("result-years").textContent = Number.isFinite(current.years)
      ? current.years
      : "";
    $("status").textContent = output.message;
    $("download").disabled = !output.result;
    if (!output.result) {
      cards.replaceChildren();
      $("breakeven").textContent = "";
      $("chart").replaceChildren();
      return;
    }
    if (historical) {
      set("price", output.values.price);
      set("rent", output.values.rent);
    }
    const buyer = output.result.buyer_today >= output.result.other_today,
      other =
        current.mode === "investor"
          ? "Investing instead"
          : "Renting and investing";
    cards.replaceChildren(
      card("Buying", output.result.buyer_today, "buying", buyer),
      card(other, output.result.other_today, "other", !buyer),
    );
    if (historical) {
      $("breakeven").textContent =
        `Actual prices, rents, inflation and mortgage rates from ${current.start_year}; results are in today's dollars.`;
      show_range(current);
    } else {
      const point = C.breakeven(current);
      $("breakeven").textContent =
        `Buying comes out ahead if prices grow faster than ${point.label ?? percent(point.growth)} a year.`;
    }
    draw(output.rows, historical ? output.values : current, historical);
  }
  function update_backtest_fields() {
    const historical = view === "backtest";
    const actual_return = historical && form.elements.alternative_type.value === "term_deposit";
    for (const key of ["rate_1", "rate_2", "fixed_years", "inflation", "price_growth", "rent_growth"]) {
      form.elements[key].closest("label").hidden = historical;
    }
    for (const key of ["alt_return", "alt_tax"]) {
      form.elements[key].closest("label").hidden = actual_return;
    }
  }
  function sync_mode_buttons() {
    document.querySelectorAll("[data-mode]").forEach((button) => {
      const selected = button.dataset.mode === form.dataset.mode;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
  }
  function set_view(next) {
    if (next === "backtest" && view !== "backtest") {
      forward_price_rent = {
        price: form.elements.price.value,
        rent: form.elements.rent.value,
      };
    }
    if (next === "forward" && view === "backtest" && forward_price_rent) {
      form.elements.price.value = forward_price_rent.price;
      form.elements.rent.value = forward_price_rent.rent;
    }
    view = next;
    document
      .querySelectorAll("[data-view]")
      .forEach((button) =>
        button.classList.toggle("selected", button.dataset.view === view),
      );
    $("backtest-controls").hidden = view !== "backtest";
    $("range").hidden = view !== "backtest";
    form.elements.price.disabled = view === "backtest";
    form.elements.rent.disabled = view === "backtest";
    update_backtest_fields();
    sync_mode_buttons();
    if (view === "backtest") start_years(form.elements.place.value);
    render();
  }
  // District bond rents start part-way through 1993, so districts start in 1994.
  const first_start_year = (place) => (place === "New Zealand" ? 1993 : 1994);
  function start_years(place) {
    const minimum = first_start_year(place);
    const current = values();
    const candidates = [
      ...new Set(
        districts.quarterly
          .filter((row) => row.area === place)
          .map((row) => Number(row.quarter.slice(0, 4)))
          .filter((year) => Number.isInteger(year) && year >= minimum),
      ),
    ].sort((a, b) => a - b);
    const years = candidates.filter((year) => C.backtest(
      { ...current, place }, history, districts,
      { start_year: year, rate_type: current.rate_type, alternative_type: current.alternative_type },
    ).result);
    const selected = Number(form.elements.start_year.value);
    const choice = years.includes(selected) ? selected : years.at(-1);
    $("start_year").replaceChildren(
      ...years.map((year) => new Option(year, year, false, year === choice)),
    );
  }
  async function start() {
    add_fields();
    const responses = await Promise.all([
      fetch("districts.json"),
      fetch("history.json"),
    ]);
    if (!responses.every((response) => response.ok))
      throw new Error("Could not load housing defaults.");
    districts = await responses[0].json();
    history = await responses[1].json();
    const places = [
      ...new Set(districts.quarterly.map((row) => row.area)),
    ].sort((a, b) => a.localeCompare(b));
    $("place").replaceChildren(
      ...places.map(
        (place) => new Option(place, place, false, place === C.defaults.place),
      ),
    );
    form.dataset.mode = "owner";
    Object.entries(C.defaults).forEach(([key, value]) => {
      if (
        form.elements[key] &&
        !["place", "dwelling", "bedrooms"].includes(key)
      )
        set(key, value);
    });
    defaults_for_place();
    set_view("forward");
    form.addEventListener("input", (event) => {
      if (event.target.name === "deposit") deposit_changed = true;
      if (
        ["place", "dwelling", "bedrooms"].includes(event.target.name) &&
        view === "forward"
      )
        defaults_for_place();
      if (view === "backtest" && [
        "place", "dwelling", "bedrooms", "years", "rate_type", "alternative_type",
      ].includes(event.target.name)) start_years(form.elements.place.value);
      if (event.target.name === "alternative_type") update_backtest_fields();
      render();
    });
    form.addEventListener("change", (event) => {
      if (view === "backtest" && [
        "place", "dwelling", "bedrooms", "years", "rate_type", "alternative_type",
      ].includes(event.target.name)) start_years(form.elements.place.value);
      if (event.target.name === "alternative_type") update_backtest_fields();
      render();
    });
    document.querySelectorAll("[data-mode]").forEach((button) =>
      button.addEventListener("click", () => {
        const selected = button.dataset.mode;
        $("investor-fields").hidden = selected !== "investor";
        if (!deposit_changed)
          set("deposit", selected === "investor" ? 0.3 : 0.2);
        form.dataset.mode = selected;
        sync_mode_buttons();
        if (view === "backtest") start_years(form.elements.place.value);
        render();
      }),
    );
    document
      .querySelectorAll("[data-view]")
      .forEach((button) =>
        button.addEventListener("click", () => set_view(button.dataset.view)),
      );
    $("download").addEventListener("click", () => {
      const current = values(),
        output =
          view === "backtest"
            ? C.backtest(current, history, districts, {
                start_year: Number(current.start_year),
                rate_type: current.rate_type,
                alternative_type: current.alternative_type,
              })
            : C.run(current),
        blob = new Blob(["\ufeff", C.to_csv(current, output)], {
          type: "text/csv;charset=utf-8",
        }),
        link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "altitude-buy-or-rent.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  start().catch((error) => {
    $("status").textContent = error.message;
  });
})();
