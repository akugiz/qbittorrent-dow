"""Expose per-torrent download rates from configured qBittorrent clients."""
import logging

import voluptuous as vol
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv

DOMAIN = "qbittorrent_download_rates"
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)
_LOGGER = logging.getLogger(__name__)


async def async_setup(hass, config):
    async def get_rates(call):
        rates = {}
        transfers = {}
        for entry in hass.config_entries.async_loaded_entries("qbittorrent"):
            server_state = (entry.runtime_data.data or {}).get("server_state") or {}
            transfers[entry.entry_id] = {
                key: server_state.get(key)
                for key in ("dl_info_speed", "up_info_speed", "alltime_dl", "alltime_ul")
            }
            try:
                torrents = await entry.runtime_data.get_torrents("all")
            except HomeAssistantError as error:
                _LOGGER.debug("Could not read speeds for %s: %s", entry.title, error)
                continue
            rates[entry.entry_id] = {
                torrent["hash"]: torrent["dlspeed"] for torrent in torrents
            }
        return {"rates": rates, "transfers": transfers}

    hass.services.async_register(
        DOMAIN, "get_rates", get_rates, schema=vol.Schema({}),
        supports_response=SupportsResponse.ONLY,
    )
    return True
