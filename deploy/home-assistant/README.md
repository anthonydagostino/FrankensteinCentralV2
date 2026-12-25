# Home Assistant for the Smart home page

Home Assistant talks to the devices; the dashboard talks only to Home Assistant. Nothing here has run on the OptiPlex yet.

## 1. Start it

```
cd deploy/home-assistant && docker compose up -d
```

Open `http://192.168.1.185:8123`, create your account, and make one area per room (Settings, Areas). The rooms on the dashboard are these areas.

## 2. Connect the dashboard

In Home Assistant open your profile (bottom left), then Security, then Long-lived access tokens, and create one. Use an administrator account: only an administrator's token can tell the dashboard which room a device is in. In the dashboard's `.env`:

```
HOMEASSISTANT_URL=http://192.168.1.185:8123
HOMEASSISTANT_TOKEN=<the token>
HOMEASSISTANT_PUBLIC_URL=http://192.168.1.185:8123
MOCK_SMARTHOME=false
```

Then `docker compose up -d` in the repository root. If the page says Home Assistant is unreachable, the firewall on the box is blocking the dashboard's container from port 8123.

## 3. Roborock

Set it up in the Roborock app first (the Mi Home app does not work with this). In Home Assistant: Settings, Devices and services, Add integration, Roborock, your email, then the code it sends. This works in the current apartment too, there is no need to wait for the move.

## 4. Webcam

1. Plug it into the OptiPlex by USB and check that `/dev/video0` exists.
2. `docker compose --profile camera up -d`
3. In Home Assistant add the integration "Generic Camera" with still image URL `http://127.0.0.1:1984/api/frame.jpeg?src=room` and stream source `rtsp://127.0.0.1:8554/room`.
4. Aim it, then set the close-ups (window, thermostat) under `views` in `config/smarthome.yaml`.

The picture shows only in a full session, never on the kiosk, and the eye button blurs it. A webcam can be used by one program at a time.

## 5. Bulbs, plugs, sensors

Add the brand's integration in Home Assistant and give each device an area. It shows on the dashboard within 15 seconds.
