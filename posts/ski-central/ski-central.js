(() => {
  const map = L.map("map", {zoomControl: true, scrollWheelZoom: true, minZoom: 5, maxZoom: 14});
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, opacity: 0.5, className: "base-tiles",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  map.fitBounds([[-46.8, 166.25], [-40.3, 174.55]], {padding: [12, 12]});
  proj4.defs("EPSG:2193", "+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +units=m +no_defs");
  const toNztm = proj4("EPSG:4326", "EPSG:2193");
  const ids = ["height", "slope", "aspect"];
  const inputs = ids.map(id => document.getElementById(id));
  const slider = document.getElementById("minimum-score");
  const minimumValue = document.getElementById("minimum-value");
  const status = document.getElementById("map-status");
  const pane = map.createPane("scorePane");
  pane.style.zIndex = "350";
  pane.style.pointerEvents = "none";
  const canvas = document.createElement("canvas");
  canvas.className = "score-canvas";
  pane.appendChild(canvas);
  const ctx = canvas.getContext("2d", {alpha: true});
  const stops = [[246, 240, 230], [183, 216, 212], [112, 170, 165], [44, 128, 122], [14, 107, 107]];
  let meta, source, sourceWidth, sourceHeight, mapping, footprintLayer, renderQueued = false;
  const scoreBase = location.pathname.includes("/38-ski-central/site/") ? "../output/score/" : "data/";

  function colour(score) {
    const t = Math.min(1, Math.max(0, score / 100));
    const scaled = t * (stops.length - 1);
    const a = Math.min(stops.length - 2, Math.floor(scaled));
    const f = scaled - a;
    return [0, 1, 2].map(i => Math.round(stops[a][i] + f * (stops[a + 1][i] - stops[a][i])));
  }

  function activeBands() { return inputs.map((input, i) => input.checked ? i : -1).filter(i => i >= 0); }

  function combinedScore(pixel, bands) {
    if (!bands.length) return null;
    let product = 1;
    for (const band of bands) product *= source[pixel + band] / 25;
    return product / (10 ** bands.length) * 100;
  }

  function recolour() {
    if (!mapping || !source) return;
    const bands = activeBands();
    const minimum = Number(slider.value);
    const image = ctx.createImageData(canvas.width, canvas.height);
    const out = image.data;
    if (!bands.length) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      status.textContent = "Select at least one attribute to show the heat map.";
      status.hidden = false;
      return;
    }
    for (let i = 0; i < mapping.length; i++) {
      const pixel = mapping[i];
      if (pixel < 0) continue;
      const score = combinedScore(pixel, bands);
      if (score <= 0 || score < minimum) continue;
      const rgb = colour(score);
      const target = i * 4;
      out[target] = rgb[0]; out[target + 1] = rgb[1]; out[target + 2] = rgb[2];
      out[target + 3] = Math.round(255 * (0.48 + 0.28 * score / 100));
    }
    ctx.putImageData(image, 0, 0);
    status.hidden = true;
  }

  function buildMapping() {
    if (!source || !meta) return;
    const size = map.getSize();
    const scale = Math.min(1, 720 / size.x, 600 / size.y);
    const width = Math.max(1, Math.ceil(size.x * scale));
    const height = Math.max(1, Math.ceil(size.y * scale));
    canvas.width = width; canvas.height = height;
    canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    mapping = new Int32Array(width * height);
    mapping.fill(-1);
    const world = 256 * (2 ** map.getZoom());
    const origin = map.getPixelBounds().min;
    const longitudes = new Float64Array(width);
    for (let x = 0; x < width; x++) {
      longitudes[x] = (origin.x + (x + 0.5) * size.x / width) / world * 360 - 180;
    }
    const bounds = meta.bounds_nztm_m;
    for (let y = 0; y < height; y++) {
      const worldY = origin.y + (y + 0.5) * size.y / height;
      const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * worldY / world))) * 180 / Math.PI;
      for (let x = 0; x < width; x++) {
        const [east, north] = toNztm.forward([longitudes[x], latitude]);
        const sx = Math.floor((east - bounds.west) / meta.pixel_size_m);
        const sy = Math.floor((bounds.north - north) / meta.pixel_size_m);
        if (sx < 0 || sx >= sourceWidth || sy < 0 || sy >= sourceHeight) continue;
        const pixel = (sy * sourceWidth + sx) * 4;
        if (source[pixel] === 255 && source[pixel + 1] === 255 && source[pixel + 2] === 255) continue;
        mapping[y * width + x] = pixel;
      }
    }
    recolour();
    canvas.style.visibility = "visible";
  }

  function scheduleMapping() {
    if (renderQueued || !source) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; buildMapping(); });
  }

  function valueAt(latlng) {
    if (!source || !meta) return null;
    const [east, north] = toNztm.forward([latlng.lng, latlng.lat]);
    const bounds = meta.bounds_nztm_m;
    const x = Math.floor((east - bounds.west) / meta.pixel_size_m);
    const y = Math.floor((bounds.north - north) / meta.pixel_size_m);
    if (x < 0 || x >= sourceWidth || y < 0 || y >= sourceHeight) return null;
    const pixel = (y * sourceWidth + x) * 4;
    if (source[pixel] === 255 && source[pixel + 1] === 255 && source[pixel + 2] === 255) return null;
    return pixel;
  }

  function popup(event) {
    const pixel = valueAt(event.latlng);
    const locationText = `${Math.abs(event.latlng.lat).toFixed(4)}° S, ${event.latlng.lng.toFixed(4)}° E`;
    let content = `<strong>Terrain worth exploring</strong><br>${locationText}<br>`;
    if (pixel == null) {
      content += "No displayed score at this point. The compact image covers land with a height score of at least 5.";
    } else {
      const bands = activeBands();
      const labels = ["Height", "Slope", "Aspect"];
      const score = combinedScore(pixel, bands);
      content += labels.map((label, i) => `${label}: ${(source[pixel + i] / 25).toFixed(1)} / 10`).join("<br>");
      content += `<br>Combined: ${score == null ? "No attributes selected" : `${score.toFixed(1)}%`}`;
      content += '<br><span class="muted">Exact height (m), slope (°) and aspect direction are not stored in this image. See the score ranges below the map.</span>';
    }
    L.popup({maxWidth: 260}).setLatLng(event.latlng).setContent(content).openOn(map);
  }

  function addFootprints(data) {
    const names = {
      "Roundhill Ski Field": "Roundhill", "Mount Dobson Ski Field": "Mt Dobson",
      "Fox Peak Ski Area": "Fox Peak", "Cardrona Alpine Resort": "Cardrona",
      "The Remarkables Ski Area": "The Remarkables", "Coronet Peak Ski Area": "Coronet Peak"
    };
    const directions = {"Roundhill Ski Field": "left", "Mount Dobson Ski Field": "right",
      "Fox Peak Ski Area": "top", "Cardrona Alpine Resort": "right",
      "The Remarkables Ski Area": "bottom", "Coronet Peak Ski Area": "left"};
    footprintLayer = L.geoJSON(data, {
      filter: feature => feature.properties.kind === "winter_sports" && names[feature.properties.name],
      style: {color: "#12243D", weight: 1.4, opacity: 0.85, fillOpacity: 0, interactive: false},
      onEachFeature(feature, layer) {
        layer.bindTooltip(names[feature.properties.name], {permanent: true,
          direction: directions[feature.properties.name], className: "area-label", interactive: false});
      }
    });
    if (document.getElementById("footprints").checked) footprintLayer.addTo(map);
  }

  async function load() {
    try {
      const [metadata, outlines] = await Promise.all([
        fetch(`${scoreBase}attribute_scores_90m.json`).then(response => { if (!response.ok) throw Error("Score metadata unavailable"); return response.json(); }),
        fetch("data/ski_footprints.geojson").then(response => { if (!response.ok) throw Error("Ski-area outlines unavailable"); return response.json(); })
      ]);
      meta = metadata;
      addFootprints(outlines);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const image = new Image();
      image.src = `${scoreBase}attribute_scores_90m.png`;
      await image.decode();
      if (image.width !== meta.grid.columns || image.height !== meta.grid.rows) throw Error("Score image dimensions differ from the sidecar");
      const sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = image.width; sourceCanvas.height = image.height;
      const sourceContext = sourceCanvas.getContext("2d", {willReadFrequently: true});
      sourceContext.drawImage(image, 0, 0);
      source = sourceContext.getImageData(0, 0, image.width, image.height).data;
      sourceWidth = image.width; sourceHeight = image.height;
      buildMapping();
    } catch (error) {
      status.textContent = `Could not load terrain scores: ${error.message}.`;
      status.hidden = false;
      console.error(error);
    }
  }

  map.on("moveend zoomend resize", scheduleMapping);
  map.on("zoomstart", () => { canvas.style.visibility = "hidden"; });
  map.on("click", popup);
  inputs.forEach(input => input.addEventListener("change", recolour));
  slider.addEventListener("input", () => { minimumValue.value = `${slider.value}%`; recolour(); });
  document.getElementById("footprints").addEventListener("change", event => {
    if (!footprintLayer) return;
    if (event.target.checked) footprintLayer.addTo(map); else map.removeLayer(footprintLayer);
  });
  load();
})();
