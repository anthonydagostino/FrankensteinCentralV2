# Home Assistant for the Smart home page

Home Assistant talks to the devices; the dashboard talks only to Home Assistant. Nothing here has run on the OptiPlex yet.

## 1. Start it

Skip this if Home Assistant already runs on the box. A second one would start empty.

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

## 4. Logitech webcam on the OptiPlex

1. Plug it into a USB port on the OptiPlex.
2. On the OptiPlex, from the repository root: `deploy/home-assistant/camera.sh`. It finds the Logitech, starts go2rtc on it and checks that a picture comes out. With two webcams plugged in, add part of the name: `deploy/home-assistant/camera.sh C920`.
3. In Home Assistant add the integration "Generic Camera" with the two addresses the script prints, name it Room and give it an area. The dashboard shows the camera with that name as live video (`webcam` in `config/smarthome.yaml`).
4. Aim it, then set the close-ups (window, thermostat) under `views` in `config/smarthome.yaml`.

The picture shows only in a full session, never on the kiosk, and the eye button blurs it. A webcam can be used by one program at a time. If it was unplugged, run the script again.

## 5. Bulbs, plugs, sensors

Add the brand's integration in Home Assistant and give each device an area. It shows on the dashboard within 15 seconds.

## 6. A second camera, in another room

Anything Home Assistant shows as a camera gets its own tab on the Smart home page, so the dashboard needs no change.

| Way | Good for | How it connects |
| --- | --- | --- |
| Wi-Fi camera (Tapo C110, C120, C210) | The simplest: it only needs an outlet | Home Assistant's TP-Link Smart Home integration. In the Tapo app first create a camera account (Device settings, Advanced settings, Camera account). |
| Wi-Fi camera (Reolink E1 Pro) | A camera that turns, or 5 GHz Wi-Fi | Home Assistant's Reolink integration |
| Another Logitech webcam on a small computer in that room (a Raspberry Pi or an old laptop) | Keeping to Logitech | go2rtc on that computer, with a login (below), then a Generic Camera |
| Another Logitech webcam on a long powered USB cable to the OptiPlex | The room next door | A second device in `docker-compose.yml` and a second stream in `go2rtc.yaml` |

Check that the exact model is on Home Assistant's supported list before buying. Avoid battery cameras (they sleep) and the Logitech Circle View (it is made for Apple Home).

Give the Wi-Fi camera a fixed address in the router, and block its internet access there once it works if you want it local only.

For a webcam on another computer, go2rtc has to answer the network, so its `go2rtc.yaml` needs a login. Use a password of its own:

```
app:
  modules: [api, rtsp, v4l2, mjpeg]
api:
  listen: ":1984"
  username: camera
  password: <a new password>
rtsp:
  listen: ""
streams:
  bedroom: v4l2:device?video=/dev/video0&input_format=mjpeg&video_size=1280x720&framerate=15
```

The Generic Camera's still image URL is then `http://<that computer>:1984/api/frame.jpeg?src=bedroom` with that username and password, and the stream source stays empty.

**When the second camera is added**, name the first one on each close-up in `config/smarthome.yaml`, for example `{ name: Window, camera: camera.room, zoom: [0.05, 0.05, 0.5] }`. Without a name a close-up belongs to whichever camera is listed first (by room, then name), and that can change.
