const QB_OPTIONS = {
  show_downloads: "Downloading torrents",
  show_completed: "Completed torrents",
  show_other: "Other torrents (queued, stalled, paused or errored)",
  show_download_speed: "Download speed",
  show_upload_speed: "Upload speed",
  show_totals: "Lifetime transfer totals",
  show_graphs: "Speed history",
  show_counts: "Status counts",
  show_torrent_speed: "Per-torrent download speed",
  show_progress: "Progress",
  show_eta: "Time remaining",
  show_ratio: "Share ratio",
};
const DEFAULT_REFRESH_SECONDS = 3;
const QB_DEFAULTS = Object.fromEntries(Object.keys(QB_OPTIONS).map(key =>
  [key, !["show_completed", "show_other"].includes(key)]));
const downloading = new Set(["downloading", "forcedDL", "metaDL", "forcedMetaDL"]);
const completed = new Set(["uploading", "stalledUP", "checkingUP", "stoppedUP", "queuedUP", "forcedUP", "pausedUP"]);
const paused = new Set(["stoppedUP", "pausedUP", "stoppedDL", "pausedDL"]);
const seeding = new Set(["uploading", "forcedUP", "stalledUP"]);
const torrentViews = {
  all: {label: "All", matches: () => true},
  downloads: {label: "Downloading", matches: row => downloading.has(row.status)},
  seeding: {label: "Seeding", matches: row => seeding.has(row.status)},
  paused: {label: "Paused", matches: row => paused.has(row.status)},
};
const errors = new Set(["error", "missingFiles"]);
const labels = {
  downloading: "Downloading", forcedDL: "Downloading", metaDL: "Getting metadata",
  forcedMetaDL: "Getting metadata", uploading: "Seeding", forcedUP: "Seeding",
  stalledUP: "Seeding · idle", queuedUP: "Queued to seed", checkingUP: "Checking",
  queuedDL: "Queued", stalledDL: "Stalled", checkingDL: "Checking", missingFiles: "Missing files",
};
function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}
function quantity(bytes, rate = false) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return (bytes / 1024 ** i).toLocaleString(undefined, {maximumFractionDigits: 2}) + " " + units[i] + (rate ? "/s" : "");
}

class QBittorrentDownloadsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.history = [];
    this.collapsed = false;
    this.shadowRoot.addEventListener("click", event => {
      const tab = event.target.closest("button[data-view]");
      if (tab) {
        this.view = tab.dataset.view;
        this.render();
        this.shadowRoot.querySelector(`button[data-view="${this.view}"]`)?.focus();
        return;
      }
      if (event.target.closest(".toggle")) {
        this.collapsed = !this.collapsed;
        this.render();
        this.shadowRoot.querySelector(".toggle")?.focus();
      }
    });
  }

  static getStubConfig() { return { title: "qBittorrent", refresh_interval: DEFAULT_REFRESH_SECONDS, ...QB_DEFAULTS }; }
  static getConfigForm() {
    return {
      schema: [
        {name:"title", selector:{text:{}}},
        {name:"refresh_interval", default:DEFAULT_REFRESH_SECONDS, selector:{number:{
          min:1, max:300, step:1, mode:"box", unit_of_measurement:"s",
        }}},
        {name:"client", selector:{device:{integration:"qbittorrent"}}},
        ...Object.keys(QB_OPTIONS).map(name => ({name, default:QB_DEFAULTS[name], selector:{boolean:{}}})),
      ],
      computeLabel: field => QB_OPTIONS[field.name] || ({title:"Card title", refresh_interval:"Refresh interval (seconds)", client:"qBittorrent device (optional)"}[field.name]),
    };
  }
  setConfig(config) {
    const previous = this.config;
    const changed = previous?.client !== config.client;
    const seconds = Number(config.refresh_interval);
    const interval = Number.isInteger(seconds) && seconds >= 1 && seconds <= 300 ? seconds : DEFAULT_REFRESH_SECONDS;
    if (this.timer && this.config?.refresh_interval !== interval) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.config = {...QB_DEFAULTS, title:"qBittorrent", ...config, refresh_interval:interval};
    if (!previous || changed || ["show_downloads", "show_completed", "show_other"].some(key => previous[key] !== this.config[key])) {
      this.view = null;
    }
    if (changed) {
      this.history = [];
      this.snapshot = null;
      this.error = "";
    }
    this.render();
    this.start();
    if (changed && this.timer) this.refresh();
  }
  set hass(value) { this._hass = value; this.start(); }
  connectedCallback() { this.start(); }
  disconnectedCallback() { clearInterval(this.timer); this.timer = null; }
  start() {
    if (!this.isConnected || !this.config || !this._hass || this.timer) return;
    this.timer = setInterval(() => this.refresh(), this.config.refresh_interval * 1000);
    this.refresh();
  }

  // Read HA's qBittorrent sensors when the optional companion is absent.
  sensorBytes(entryId, key) {
    if (!entryId) return null;
    const entity = Object.values(this._hass.entities || {}).find(e =>
      e.platform === "qbittorrent" && (e.config_entry_id === entryId ||
        this._hass.devices?.[e.device_id]?.identifiers?.some(([d,id]) => d === "qbittorrent" && id === entryId)) &&
      (e.translation_key === key || e.entity_id.endsWith("_" + key)));
    const state = entity && this._hass.states[entity.entity_id];
    const value = Number(state?.state);
    const unit = state?.attributes?.unit_of_measurement?.replace(/\/s$/, "");
    const scale = {B:1,kB:1000,KB:1000,MB:1e6,GB:1e9,TB:1e12,KiB:1024,MiB:1024**2,GiB:1024**3,TiB:1024**4};
    return Number.isFinite(value) && value >= 0 && scale[unit] ? value * scale[unit] : null;
  }

  async refresh() {
    if (this.busy || !this.timer) return;
    this.busy = true;
    const client = this.config.client;
    const call = (domain, service, service_data) => this._hass.callWS({
      type:"call_service", domain, service, service_data, return_response:true,
    }).then(result => result.response);
    try {
      const hasRates = Boolean(this._hass.services?.qbittorrent_download_rates?.get_rates);
      const [data, extra] = await Promise.all([
        call("qbittorrent", client ? "get_torrents" : "get_all_torrents",
          client ? {device_id:client, torrent_filter:"all"} : {torrent_filter:"all"}),
        hasRates ? call("qbittorrent_download_rates","get_rates",{}).catch(() => ({})) : {},
      ]);
      if (client !== this.config.client) return;
      const selectedId = this._hass.devices?.[client]?.identifiers?.find(([d]) => d === "qbittorrent")?.[1];
      const entries = client && data?.torrents ? [[selectedId, data.torrents]] : Object.entries(data?.all_torrents || {});
      if (!entries.length) throw Error("No torrent list returned. Check the selected device.");
      const rows = [];
      const totals = {};
      for (const [entryId, torrents] of entries) {
        const rateIds = Object.keys(extra.rates || {});
        const rates = extra.rates?.[entryId] || (client && !entryId && rateIds.length === 1 ? extra.rates[rateIds[0]] : {}) || {};
        for (const [name, t] of Object.entries(torrents)) {
          if (typeof t?.status !== "string") throw Error("Torrent status missing.");
          const percent = Math.max(0, Math.min(100, parseFloat(t.percent_done) || 0));
          const group = downloading.has(t.status) ? "downloads" : completed.has(t.status) || percent === 100 ? "completed" : "other";
          rows.push({...t, name, percent, group, speed:rates[t.id]});
        }
        for (const [key, sensor] of Object.entries({dl_info_speed:"download_speed",up_info_speed:"upload_speed",alltime_dl:"alltime_download",alltime_ul:"alltime_upload"})) {
          const value = extra.transfers?.[entryId]?.[key] ?? this.sensorBytes(entryId, sensor);
          if (!Number.isFinite(value) || value < 0) totals[key] = null;
          else if (totals[key] !== null) totals[key] = (totals[key] || 0) + value;
        }
      }
      this.history.push(totals);
      if (this.history.length > 40) this.history.shift();
      this.snapshot = {rows, totals, hasRates};
      this.error = "";
    } catch (error) {
      if (client === this.config.client) this.error = error.message || String(error);
    } finally {
      this.busy = false;
      this.render();
      if (client !== this.config.client) this.refresh();
    }
  }

  metric(label, key, totalKey) {
    const totals = this.snapshot.totals;
    const values = this.history.map(sample => sample[key]);
    const max = Math.max(1, ...values.filter(Number.isFinite));
    const segments = [];
    let points = [];
    values.forEach((v,i) => {
      if (Number.isFinite(v)) points.push((i * 100 / 39) + "," + (23 - 21 * v / max));
      else if (points.length) { segments.push(points); points = []; }
    });
    if (points.length) segments.push(points);
    const graph = this.config.show_graphs && segments.some(s => s.length > 1)
      ? '<svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none">' +
        segments.map(s => '<polyline points="' + s.join(" ") + '"/>').join("") + '</svg>' : "";
    return '<div class="tile"><span>'+label+'</span><strong>'+quantity(totals[key],true)+'</strong>'+
      (this.config.show_totals ? '<small>'+quantity(totals[totalKey])+' in total</small>' : "")+graph+'</div>';
  }

  row(t) {
    const c = this.config;
    const details = [paused.has(t.status) ? "Paused" : labels[t.status] || t.status];
    if (c.show_progress) details.push(t.percent.toFixed(1) + "%");
    if (c.show_torrent_speed && this.snapshot.hasRates) details.push("↓ " + quantity(t.speed,true));
    if (c.show_eta && t.group !== "completed" && t.eta && t.eta !== "None") details.push(t.eta + " left");
    if (c.show_ratio && t.ratio != null) details.push("Ratio " + t.ratio);
    return '<li><div class="name" title="'+escapeText(t.name)+'">'+escapeText(t.name)+'</div>'+
      (c.show_progress ? '<progress aria-label="Progress" max="100" value="'+t.percent+'"></progress>' : "")+
      '<small>'+escapeText(details.join(" · "))+'</small></li>';
  }

  render() {
    const c = this.config;
    if (!c) return;
    let content = "";
    let status = "";
    if (this.error || !this.snapshot) content = '<small>'+escapeText(this.error || "Loading torrents…")+'</small>';
    else {
      const {rows, totals} = this.snapshot;
      const dl = totals.dl_info_speed, up = totals.up_info_speed;
      if (Number.isFinite(dl) && Number.isFinite(up)) status = dl > 0 ? (up > 0 ? "Downloading and seeding" : "Downloading") : up > 0 ? "Seeding" : "Idle";
      const tiles = (c.show_download_speed ? this.metric("↓ Download","dl_info_speed","alltime_dl") : "") +
        (c.show_upload_speed ? this.metric("↑ Upload","up_info_speed","alltime_ul") : "");
      if (tiles) content += '<div class="metrics">'+tiles+'</div>';
      if (c.show_counts) {
        const counts = {Active:rows.filter(t=>downloading.has(t.status) || ["uploading","forcedUP"].includes(t.status)).length,
          Paused:rows.filter(t=>paused.has(t.status)).length, Inactive:rows.filter(t=>t.status.startsWith("stalled")).length,
          Errors:rows.filter(t=>errors.has(t.status)).length, Total:rows.length};
        content += '<div class="counts">'+Object.entries(counts).map(([k,v])=>'<div><b>'+v+'</b><small>'+k+'</small></div>').join("")+'</div>';
      }
      if (c.show_downloads || c.show_completed || c.show_other) {
        const configured = !c.show_other && !c.show_completed ? "downloads"
          : c.show_other && c.show_completed && c.show_downloads ? "all" : "configured";
        const selected = this.view || configured;
        const views = {...torrentViews};
        if (configured === "configured") {
          views.configured = {label: "Configured", matches: row => c["show_" + row.group]};
        }
        const visible = rows.filter(views[selected].matches);
        content += '<button type="button" class="toggle" aria-expanded="'+!this.collapsed+'">Torrents <span>'+visible.length+' / '+rows.length+' '+(this.collapsed ? "▸" : "▾")+'</span></button>';
        if (!this.collapsed) {
          content += '<div class="torrent-views" role="group" aria-label="Torrent filters">' +
            Object.entries(views).map(([key, view]) =>
              `<button type="button" data-view="${key}" aria-pressed="${selected === key}">${view.label} · ${rows.filter(view.matches).length}</button>`
            ).join("") + '</div>';
        }
        if (!this.collapsed) content += visible.length ? '<ul>'+visible.map(t=>this.row(t)).join("")+'</ul>' : '<small>No torrents match the selected filters.</small>';
      }
    }
    const focusedView = this.shadowRoot.activeElement?.dataset.view;
    this.shadowRoot.innerHTML = '<style>'+QB_STYLE+'</style><ha-card><header><ha-icon icon="mdi:download-network-outline"></ha-icon><h2>'+escapeText(c.title || "qBittorrent")+'</h2>'+
      (status ? '<span class="badge">'+status+'</span>' : "")+'</header>'+content+'</ha-card>';
    if (focusedView) this.shadowRoot.querySelector(`button[data-view="${focusedView}"]`)?.focus({preventScroll:true});
  }
  getCardSize() { return 4; }
}

const QB_STYLE = `
  ha-card{display:block;padding:14px;color:var(--primary-text-color)}
  header,.metrics,.counts,.toggle{display:flex;align-items:center;gap:8px}
  header{flex-wrap:wrap;margin-bottom:12px} header ha-icon{padding:7px;border-radius:50%;background:var(--secondary-background-color);color:var(--success-color,#65a96a)}
  h2{margin:0;font:inherit;font-weight:600;font-size:16px;line-height:1.3}
  .badge{font-size:11px;padding:3px 8px;border-radius:20px;background:var(--secondary-background-color)}
  .metrics,.counts{align-items:stretch;margin-bottom:8px}.tile,.counts>div{flex:1;min-width:0;background:var(--secondary-background-color);border-radius:11px;padding:10px}
  .tile{position:relative;overflow:hidden;padding-bottom:24px}.tile span,.tile small{font-size:12px}.tile strong{display:block;font-size:20px;margin:4px 0}
  svg{position:absolute;bottom:0;left:0;width:100%;height:22px;color:var(--success-color,#65a96a)}.tile:nth-child(2) svg{color:var(--primary-color)}
  polyline{fill:none;stroke:currentColor;stroke-width:1.5;vector-effect:non-scaling-stroke}
  .counts{gap:4px;flex-wrap:wrap}.counts>div{text-align:center;padding:6px 2px}.counts small{display:block;font-size:11px}
  .torrent-views{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}
  .torrent-views button{padding:5px 10px;border:1px solid var(--divider-color);border-radius:16px;background:var(--secondary-background-color);color:var(--primary-text-color);font:inherit;font-size:12px;cursor:pointer}
  .torrent-views button[aria-pressed=true]{background:var(--primary-color);color:var(--text-primary-color,white)}
  .toggle{width:100%;justify-content:space-between;padding:8px 0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer}
  ul{margin:0;padding:0;list-style:none}li{padding:8px 0;border-top:1px solid var(--divider-color)}.name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  progress{display:block;width:100%;height:6px;margin:4px 0;accent-color:var(--success-color,#65a96a)}small{color:var(--secondary-text-color)}
`;

if (!customElements.get("qbittorrent-downloads-card")) customElements.define("qbittorrent-downloads-card", QBittorrentDownloadsCard);
window.customCards = window.customCards || [];
if (!window.customCards.some(card => card.type === "qbittorrent-downloads-card")) {
  window.customCards.push({type:"qbittorrent-downloads-card", name:"qBittorrent Downloads Card", description:"Torrent activity and transfer speeds."});
}
