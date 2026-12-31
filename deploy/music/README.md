# Music at set times

Spotify plays from the monitor's speaker on the OptiPlex, at times you set on the Smart home page. Three pieces:

- **The speaker**: Spotify's own player for small machines (Soloist) runs on the OptiPlex and shows up in Spotify as `OptiPlex`.
- **The login**: Home Assistant's Spotify integration holds it. The dashboard never sees your Spotify password or keys.
- **The schedule**: the dashboard decides when, what, how loud, and whether you are home.

You need Spotify Premium. Type both keys below yourself, on the page or in the terminal that asks. Never paste them into a chat.

## 1. The speaker (on the OptiPlex, about 10 minutes)

1. Sign in at https://developer.spotify.com/dashboard with your Spotify account and accept the terms.
2. In the repository folder on the OptiPlex, as your own user (no sudo in front):

   ```bash
   deploy/music/setup.sh
   ```

   The first time it may ask you to restart the machine and run it again. When it asks for the key, open
   https://developer.spotify.com/dashboard/soloist, press Generate, and paste the key into the terminal.
3. It plays two short tones first, so you know the speaker works. It should end with "Done". If it cannot tell which output is the monitor, it lists them: run it again with part of the
   right name, for example `deploy/music/setup.sh analog` when the speaker is on the headphone jack.
4. On your phone, on the same Wi-Fi: open Spotify, play something, press the devices button, pick **OptiPlex**. You should
   hear it from the monitor. This is needed once.

No sound? Check the monitor's own volume in its menu first, then that the monitor is awake.

## 2. The login (in a browser, about 5 minutes)

1. At https://developer.spotify.com/dashboard press **Create app**. Any name. Redirect URI, exactly:
   `https://my.home-assistant.io/redirect/oauth`. Tick **Web API**. Save.
2. In Home Assistant (http://192.168.1.185:8123): Settings, Devices & services, Add integration, **Spotify**.
3. It asks for the Client ID and Client secret: copy them from the app's Settings on the Spotify page.
4. Press Agree on Spotify's page. If my.home-assistant.io asks for your address, it is `http://192.168.1.185:8123`.

Within a minute the Smart home page shows the player instead of the setup steps.

## 3. The schedule

On the Smart home page press **Add music**: pick a playlist (or paste a link from Spotify: Share, Copy link), the time, the days, the
volume, and when it stops. Press the play button on its row to hear it right now. Home Assistant finds a new speaker within 5 minutes.

## What it does by itself

- Stays quiet while you travel, or when your phone says you left home.
- Stays quiet when music is already playing somewhere on your account: Spotify plays in one place at a time.
- Tries for 5 minutes if the speaker is missing, then sends a push that it did not start.
- Wakes the monitor for music at night (its speaker is silent while the screen sleeps) and puts it back to sleep when the music
  stops by itself. Turn this off with `wakes_screen: false` in `config/smarthome.yaml`.
- Updates the player every night at 4:20, because Spotify's builds stop working after 90 days.

## When something is off

```bash
systemctl --user status frankenstein-music
```

```bash
journalctl --user -u frankenstein-music -n 30
```

| It says | Do this |
| --- | --- |
| `client expired` | `deploy/music/update.sh` |
| `make sure the API key is valid` | Delete `~/.local/share/soloist/credentials/api_key`, run `deploy/music/setup.sh` again |
| The speaker is not in the Spotify app | Same Wi-Fi? Then `systemctl --user restart frankenstein-music` |

The player runs in a small Docker container (`frankenstein-music`), because Spotify builds it for newer systems than
Ubuntu 22.04. `setup.sh` makes it; you never start it by hand.

To remove it: `systemctl --user disable --now frankenstein-music.service frankenstein-music-update.timer`.
