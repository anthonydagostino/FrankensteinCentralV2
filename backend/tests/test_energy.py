"""The energy tile: power and meters from Home Assistant, today's kWh from the readings, and the lights-on-while-away chip."""

from __future__ import annotations

from datetime import date

from app.config_loader import EnergyConfig, SmartHomeConfig
from app.services.attention import build_attention
from app.services.energy import away_chip, build_energy, is_away, kwh_for_day, readings_rows
from app.services.smarthome import build_home
from app.util import utcnow

from .conftest import api_client
from .test_smarthome import STATES, state

TODAY = date(2026, 12, 20)
POWER = [
    state("sensor.home_power", "412", friendly_name="Home power", device_class="power", unit_of_measurement="W"),
    state("sensor.heater_power", "180", friendly_name="Heater", device_class="power", unit_of_measurement="W"),
    state("sensor.tv_power", "0.064", friendly_name="TV", device_class="power", unit_of_measurement="kW"),
    state("sensor.dead_power", "unavailable", friendly_name="Dead", device_class="power", unit_of_measurement="W"),
    state("sensor.meter", "1834.2", friendly_name="Meter", device_class="energy", state_class="total_increasing", unit_of_measurement="kWh"),
]


def test_power_and_meters_become_energy():
    home = build_home([*STATES, *POWER], {"sensor.heater_power": "Bedroom"}, SmartHomeConfig())
    assert sorted(p["watts"] for p in home["power"]) == [64.0, 180.0, 412.0], "the unavailable one is left out, kW becomes W"
    e = home["energy"]
    assert e["watts_now"] == 412.0 and e["main"] == "sensor.home_power", "the sensor that covers the others is the whole home"
    assert [(t["name"], t["watts"], t["room"]) for t in e["top"]] == [("Heater", 180.0, "Bedroom"), ("TV", 64.0, None)]
    assert home["meters"][0]["kwh"] == 1834.2 and not home["meters"][0]["daily"]
    # the plugs alone are summed; a named main wins over the guess
    plugs = build_home(POWER[1:3], {}, SmartHomeConfig())
    assert plugs["energy"]["watts_now"] == 244.0 and plugs["energy"]["main"] is None and len(plugs["energy"]["top"]) == 2
    named = build_home(POWER, {}, SmartHomeConfig(energy=EnergyConfig(main="sensor.tv_power")))
    assert named["energy"]["watts_now"] == 64.0 and named["energy"]["main"] == "sensor.tv_power"


def test_readings_and_today():
    home = build_home(POWER, {}, SmartHomeConfig())
    assert readings_rows(home, TODAY) == [("2026-12-20", "sensor.meter", 1834.2, 1834.2)]
    assert kwh_for_day([]) is None
    assert kwh_for_day([{"first": 1830.0, "latest": 1834.2}]) == 4.2
    assert kwh_for_day([{"first": 1830.0, "latest": 1.5}]) == 1.5, "a meter that reset counts what it shows since"
    readings = [
        {"day": "2026-12-19", "entity": "sensor.meter", "first": 1820.0, "latest": 1830.0},
        {"day": "2026-12-20", "entity": "sensor.meter", "first": 1830.0, "latest": 1834.2},
    ]
    out = build_energy(home, readings, TODAY, 0.25, away=False)
    assert out and out["kwh_today"] == 4.2 and out["cost_today"] == 1.05 and out["watts_now"] == 412.0 and out["measured"]
    assert [d["kwh"] for d in out["days"]] == [None, None, None, None, None, 10.0, 4.2] and out["days"][-1]["day"] == "2026-12-20"
    # a daily meter says today directly, and no rate means no cost
    daily = build_home(
        [
            state(
                "sensor.today",
                "6.4",
                friendly_name="Today",
                device_class="energy",
                state_class="total",
                last_reset="2026-12-20T05:00:00+00:00",
                unit_of_measurement="kWh",
            )
        ],
        {},
        SmartHomeConfig(),
    )
    out = build_energy(daily, [], TODAY, None, away=True)
    assert out and out["kwh_today"] == 6.4 and out["cost_today"] is None and out["watts_now"] is None and out["away"]
    assert build_energy(None, [], TODAY, None, False) is None
    bare = build_energy(build_home(STATES, {}, SmartHomeConfig()), [], TODAY, None, False)
    assert bare and not bare["measured"] and bare["lights_on"] == ["Lamp"] and bare["switches_on"] == ["Plug"]


def test_away_and_the_chip():
    assert is_away("OFFICE", None, "home") and is_away("VACATION", {"zone": "home", "event": "arrive"}, "home")
    assert not is_away("HOME", None, "home")
    assert is_away("HOME", {"zone": "home", "event": "leave"}, "home")
    assert is_away("HOME", {"zone": "union", "event": "arrive"}, "home")
    assert not is_away("HOME", {"zone": "home", "event": "arrive"}, "home")
    home = build_home(STATES, {}, SmartHomeConfig())
    assert away_chip(home, away=False) is None
    chip = away_chip(home, away=True)
    assert chip == {"title": "1 light on while away", "detail": "Lamp and the plug. One press turns the lights off."}
    assert away_chip(build_home([], {}, SmartHomeConfig()), away=True) is None


def test_the_route_and_the_strip(tmp_path_factory):
    client = api_client(tmp_path_factory, load=("smarthome",), login=True)
    st = client.app.state.fc
    st.record_energy()
    env = client.get("/api/smart-home/energy").json()
    assert env["module"] == "energy" and env["status"] == "ok"
    d = env["data"]
    assert d["watts_now"] == 412.0 and d["top"][0]["name"] == "Desk heater" and d["kwh_today"] == 6.4 and d["measured"]
    assert d["days"][-1]["kwh"] == 6.4 and len(d["days"]) == 7
    row = st.db.fetchone("SELECT first, latest FROM energy_readings WHERE entity = 'sensor.home_energy'")
    assert row and row["first"] == 1834.2
    items = build_attention(st.cache, None, None, utcnow(), away=True)
    chip = next(i for i in items if i["icon"] == "lightbulb")
    assert chip["title"] == "2 lights on while away" and chip["link"] == "/smart-home" and chip["severity"] == "warning"
    assert not any(i["icon"] == "lightbulb" for i in build_attention(st.cache, None, None, utcnow()))
