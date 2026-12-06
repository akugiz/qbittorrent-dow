# qBittorrent Downloads Card

A Home Assistant card with download and upload tiles, lifetime totals, recent speed graphs, status counts, and a collapsible torrent list. It refreshes every 3 seconds by default. Change **Refresh interval (seconds)** in the visual editor to any whole number from 1 to 300. The graphs accumulate while the dashboard is open.

## Install

Set up Home Assistant’s built-in qBittorrent integration. The card uses its `qbittorrent.get_all_torrents` action.

1. In HACS, add this GitHub repository as a custom repository in the Dashboard category.
2. Install qBittorrent Downloads Card and refresh your browser.
3. Edit your dashboard, select **Add card → qBittorrent Downloads Card** and choose the sections you want. Manual YAML also works.

```yaml
type: custom:qbittorrent-downloads-card
title: qBittorrent
refresh_interval: 3
show_downloads: true
show_completed: true
show_other: false
show_download_speed: true
show_upload_speed: true
```

For manual installation, place the JavaScript file under `/config/www/` and register `/local/qbittorrent-downloads-card.js` as a JavaScript module in Dashboard resources.

To track the same device as Seedbox Card, copy its `client:` line into this card's YAML. With a device selected the card calls `qbittorrent.get_torrents`. Leave the device empty to combine configured clients. The counts cover all torrents. The list shows downloading torrents by default. Enable **Completed torrents** to include finished and seeding torrents, or **Other torrents** for the remaining states. You can also toggle totals, graphs, counts, progress, ETA, ratio and per-torrent speed in the editor.

In the expanded **Torrents** section, tap **All**, **Downloading**, **Seeding**, or **Paused** to switch views. Each button shows a live count across the selected clients. **All** includes queued and errored torrents. **Seeding** includes idle seeds; **Paused** includes stopped uploads and downloads. The editor switches set the starting view. A custom combination is available under **Configured**.

## Per-torrent download speed

Download this repository using **Code → Download ZIP**. Extract it and copy the entire `custom_components/qbittorrent_download_rates` folder into your Home Assistant `/config/custom_components/` directory. Add the following top-level line to `/config/configuration.yaml` and restart Home Assistant:

```yaml
qbittorrent_download_rates:
```

Update the dashboard card through HACS and refresh the browser. The optional companion supplies per-torrent download speeds by instance and torrent hash. Version 1.1.0 also supplies server-wide speeds and lifetime totals. If you already installed the companion manually, replace its folder with the updated version and restart Home Assistant.

Without the companion, the transfer tiles look for qBittorrent’s Home Assistant speed and lifetime sensors. A dash means no measurement is available. The torrent filters and progress list work with the built-in integration alone.
