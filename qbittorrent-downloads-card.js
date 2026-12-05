class QBittorrentDownloadsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 16px; }
        h2 { font-size: 18px; font-weight: 500; margin: 0 0 12px; }
        table { width: 100%; table-layout: fixed; border-collapse: collapse; }
        th, td { padding: 8px 3px; text-align: left; }
        th, small { color: var(--secondary-text-color); font-weight: normal; }
        th:nth-child(2) { width: 18%; }
        th.speed { width: 20%; }
        th:last-child { width: 22%; }
        td { border-top: 1px solid var(--divider-color); }
        td:first-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        progress { display: block; width: 90%; height: 6px; accent-color: var(--primary-color); }
        [hidden] { display: none; }
      </style>
      <ha-card><h2></h2><table hidden><thead><tr><th>Name</th><th>Progress</th><th class="speed" hidden>Speed</th><th>ETA</th></tr></thead><tbody></tbody></table><small>Loading downloads…</small></ha-card>`;
  }

  setConfig(config) {
    this.client = config.client;
    this.shadowRoot.querySelector("h2").textContent = config.title || "Downloading now";
  }

  set hass(value) {
    this._hass = value;
    this.start();
  }

  connectedCallback() { this.start(); }

  disconnectedCallback() {
    clearInterval(this.timer);
    this.timer = null;
  }

  start() {
    if (!this.isConnected || !this._hass || this.timer) return;
    this.timer = setInterval(() => this.refresh(), 15000);
    this.refresh();
  }

  async refresh() {
    if (this.busy) return;
    this.busy = true;
    const table = this.shadowRoot.querySelector("table");
    const message = this.shadowRoot.querySelector("small");
    try {
      const client = this.client;
      const result = await this._hass.callWS({
        type: "call_service", domain: "qbittorrent", service: client ? "get_torrents" : "get_all_torrents",
        service_data: client ? { device_id: client, torrent_filter: "all" } : { torrent_filter: "all" }, return_response: true
      });
      if (client !== this.client) return;
      const response = result?.response;
      const instances = client && response?.torrents ? [response.torrents] : Object.values(response?.all_torrents || {});
      if (!instances.length) throw new Error("No torrent list returned. Check the qBittorrent device selected in client.");
      const states = new Map();
      const hasRates = Boolean(this._hass.services?.qbittorrent_download_rates?.get_rates);
      this.shadowRoot.querySelector("th.speed").hidden = !hasRates;
      let rates = {};
      if (hasRates) {
        try {
          const result = await this._hass.callWS({
            type: "call_service", domain: "qbittorrent_download_rates", service: "get_rates",
            service_data: {}, return_response: true
          });
          rates = result.response.rates;
        } catch {
          // Keep the existing download list usable when rate collection is unavailable.
        }
      }
      const selectedEntry = client && this._hass.devices?.[client]?.identifiers
        ?.find(([domain]) => domain === "qbittorrent")?.[1];
      const body = table.tBodies[0];
      body.replaceChildren();
      for (const [index, torrents] of instances.entries()) {
        const entryId = client ? selectedEntry : Object.keys(response.all_torrents)[index];
        const instanceRates = rates[entryId] || (client && !entryId && Object.keys(rates).length === 1 ? Object.values(rates)[0] : {});
        for (const [name, torrent] of Object.entries(torrents)) {
          if (typeof torrent?.status !== "string") throw new Error("Torrent status missing from integration response.");
          states.set(torrent.status, (states.get(torrent.status) || 0) + 1);
          if (!["downloading", "forcedDL", "metaDL", "forcedMetaDL"].includes(torrent.status)) continue;
          const row = body.insertRow();
          const title = row.insertCell();
          title.textContent = title.title = name;
          const cell = row.insertCell();
          const percent = Math.min(100, Math.max(0, parseFloat(torrent.percent_done) || 0));
          cell.textContent = Math.round(percent) + "%";
          const bar = document.createElement("progress");
          bar.max = 100;
          bar.value = percent;
          bar.setAttribute("aria-label", name);
          cell.append(bar);
          if (hasRates) {
            row.insertCell().textContent = this.formatRate(instanceRates[torrent.id]);
          }
          row.insertCell().textContent = torrent.eta && torrent.eta !== "None" ? torrent.eta : "—";
        }
      }
      table.hidden = !body.rows.length;
      message.hidden = !table.hidden;
      const summary = Array.from(states, ([state, count]) => count + " " + state).join(", ");
      message.textContent = "No torrents downloading · " + (summary || "0 torrents returned");
    } catch (error) {
      table.hidden = true;
      message.hidden = false;
      message.textContent = "Could not load downloads. " + (error.message || String(error));
    } finally {
      this.busy = false;
    }
  }

  formatRate(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return bytes + " B/s";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KiB/s";
    return (bytes / 1048576).toFixed(1) + " MiB/s";
  }

  getCardSize() { return 3; }
}
if (!customElements.get("qbittorrent-downloads-card")) {
  customElements.define("qbittorrent-downloads-card", QBittorrentDownloadsCard);
}
