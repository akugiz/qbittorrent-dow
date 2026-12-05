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
        th:nth-child(2) { width: 24%; }
        th:last-child { width: 22%; }
        td { border-top: 1px solid var(--divider-color); }
        td:first-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        progress { display: block; width: 90%; height: 6px; accent-color: var(--primary-color); }
        [hidden] { display: none; }
      </style>
      <ha-card><h2></h2><table hidden><thead><tr><th>Name</th><th>Progress</th><th>ETA</th></tr></thead><tbody></tbody></table><small>Loading downloads…</small></ha-card>`;
  }

  setConfig(config) {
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
      const result = await this._hass.callWS({
        type: "call_service", domain: "qbittorrent", service: "get_all_torrents",
        service_data: { torrent_filter: "all" }, return_response: true
      });
      const instances = result?.response?.all_torrents;
      if (!instances || typeof instances !== "object" || Array.isArray(instances)) throw new Error("No response from the qBittorrent integration.");
      const body = table.tBodies[0];
      body.replaceChildren();
      for (const torrents of Object.values(instances)) {
        for (const [name, torrent] of Object.entries(torrents)) {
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
          row.insertCell().textContent = torrent.eta && torrent.eta !== "None" ? torrent.eta : "—";
        }
      }
      table.hidden = !body.rows.length;
      message.hidden = !table.hidden;
      message.textContent = "No torrents downloading.";
    } catch (error) {
      table.hidden = true;
      message.hidden = false;
      message.textContent = "Could not load downloads. " + (error.message || String(error));
    } finally {
      this.busy = false;
    }
  }

  getCardSize() { return 3; }
}
if (!customElements.get("qbittorrent-downloads-card")) {
  customElements.define("qbittorrent-downloads-card", QBittorrentDownloadsCard);
}
