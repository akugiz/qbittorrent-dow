# qBittorrent Downloads Card

A compact Home Assistant dashboard card showing torrent names, progress bars and estimated time remaining. It refreshes every 15 seconds and hides queued, paused, stalled and seeding torrents.

## Install

Set up Home Assistant’s built-in qBittorrent integration. The card uses its `qbittorrent.get_all_torrents` action.

1. In HACS, add this GitHub repository as a custom repository in the Dashboard category.
2. Install qBittorrent Downloads Card and refresh your browser.
3. Edit your dashboard, select Add card → Manual and paste the following YAML.

```yaml
type: custom:qbittorrent-downloads-card
title: Downloading now
```

For manual installation, place the JavaScript file under `/config/www/` and register `/local/qbittorrent-downloads-card.js` as a JavaScript module in Dashboard resources.

To track the same device as Seedbox Card, copy its `client:` line into this card's YAML. With a device selected the card calls `qbittorrent.get_torrents`. An empty list includes a summary of the states returned by Home Assistant.

## Per-torrent download speed

Download this repository using **Code → Download ZIP**. Extract it and copy the entire `custom_components/qbittorrent_download_rates` folder into your Home Assistant `/config/custom_components/` directory. Add the following top-level line to `/config/configuration.yaml` and restart Home Assistant:

```yaml
qbittorrent_download_rates:
```

Update the dashboard card through HACS and refresh the browser. The Speed column appears automatically when the companion service is available. It reads qBittorrent’s reported bytes per second for each torrent, matched by instance and torrent hash. An unavailable measurement displays a dash.
