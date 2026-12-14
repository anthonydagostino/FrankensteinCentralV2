import { geoContains } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { useEffect, useMemo, useRef } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { Visit } from "../api/types";

/**
 * The three.js globe itself, loaded lazily because it is the heaviest chunk in the app. The sphere wears NASA's Blue
 * Marble (public domain, bundled under /globe) with a terrain bump map; a country that holds a pin gets a soft white
 * cap drawn from the Natural Earth 1:110m outlines. A pin marks the city, never the whole country: Barcelona gets a
 * dot on Barcelona, Spain only brightens.
 */

interface CountryProps {
  name: string;
}
type Country = Feature<Geometry, CountryProps>;
type Ring = number[][];

/** Drop rings with under four distinct points: the atlas carries one such sliver (North Korea) that breaks polygon layers. */
function cleanRings(rings: Ring[]): Ring[] {
  return rings
    .map((ring) => ring.filter((pt, i) => i === 0 || pt[0] !== ring[i - 1][0] || pt[1] !== ring[i - 1][1]))
    .filter((ring, i) => i === 0 || ring.length >= 4);
}

function cleanGeometry(geometry: Geometry): Geometry | null {
  if (geometry.type === "Polygon") {
    const rings = cleanRings(geometry.coordinates);
    return rings[0].length >= 4 ? { type: "Polygon", coordinates: rings } : null;
  }
  if (geometry.type === "MultiPolygon") {
    const polygons = geometry.coordinates.map(cleanRings).filter((rings) => rings[0].length >= 4);
    return polygons.length ? { type: "MultiPolygon", coordinates: polygons } : null;
  }
  return geometry;
}

const topology = world as unknown as Topology<{ countries: GeometryCollection<CountryProps> }>;
const COUNTRIES: Country[] = (feature(topology, topology.objects.countries) as FeatureCollection<Geometry, CountryProps>).features.flatMap((c) => {
  const geometry = cleanGeometry(c.geometry);
  return geometry ? [{ ...c, geometry }] : [];
});

/** The country a point falls in, by point in polygon; null at sea. */
function countryAt(lat: number, lon: number): Country | null {
  return COUNTRIES.find((c) => geoContains(c, [lon, lat])) ?? null;
}

/** Every country a pin falls inside. */
function visitedCountries(visits: Visit[]): Country[] {
  const ids = new Set<string | number | undefined>();
  for (const v of visits) {
    const hit = countryAt(v.lat, v.lon);
    if (hit) ids.add(hit.id);
  }
  return COUNTRIES.filter((c) => ids.has(c.id));
}

/** The 3D label typeface has plain Latin only, so "Cancún" is drawn as "Cancun" on the globe (chips and the panel keep the accent). */
function plainLatin(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

const VISITED_CAP = "rgba(255, 255, 255, 0.28)";
const VISITED_EDGE = "rgba(255, 255, 255, 0.85)";
const PIN = "#ffb547";
const PIN_SELECTED = "#ffd88a";

export interface GlobeSceneProps {
  visits: Visit[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  /** A click on open globe: a new pin wanted at this spot (country filled in when the point is on land). */
  onPick: (lat: number, lon: number, country: string | null) => void;
  width: number;
  height: number;
  reducedMotion: boolean;
}

export default function GlobeScene({ visits, selectedId, onSelect, onPick, width, height, reducedMotion }: GlobeSceneProps) {
  const globe = useRef<GlobeMethods | undefined>(undefined);
  const visited = useMemo(() => visitedCountries(visits), [visits]);
  const selected = visits.find((v) => v.id === selectedId) ?? null;

  // slow idle spin, paused while a pin is open and never under reduced motion
  useEffect(() => {
    const controls = globe.current?.controls();
    if (!controls) return;
    controls.autoRotate = !reducedMotion && !selected;
    controls.autoRotateSpeed = 0.35;
    controls.enablePan = false;
    controls.minDistance = 120;
    controls.maxDistance = 420;
  }, [selected, reducedMotion, width]);

  // fly to the pin that was opened
  useEffect(() => {
    if (!selected || !globe.current) return;
    globe.current.pointOfView({ lat: selected.lat, lng: selected.lon, altitude: 1.4 }, reducedMotion ? 0 : 650);
  }, [selected, reducedMotion]);

  // first view: center on the most recent pin, or on the Atlantic if there are none yet
  const centered = useRef(false);
  const onReady = () => {
    if (centered.current || !globe.current) return;
    centered.current = true;
    const first = visits[0];
    globe.current.pointOfView(first ? { lat: first.lat, lng: first.lon, altitude: 2 } : { lat: 25, lng: -30, altitude: 2 }, 0);
  };

  return (
    <Globe
      ref={globe}
      width={width}
      height={height}
      backgroundColor="rgba(0,0,0,0)"
      globeImageUrl="/globe/earth-blue-marble.jpg"
      bumpImageUrl="/globe/earth-topology.png"
      showAtmosphere
      atmosphereColor="#8fb8ff"
      atmosphereAltitude={0.16}
      onGlobeReady={onReady}
      onGlobeClick={({ lat, lng }) => (selected ? onSelect(null) : onPick(lat, lng, countryAt(lat, lng)?.properties.name ?? null))}
      polygonsData={visited}
      polygonCapColor={() => VISITED_CAP}
      polygonSideColor={() => "rgba(255, 255, 255, 0)"}
      polygonStrokeColor={() => VISITED_EDGE}
      polygonAltitude={0.006}
      polygonsTransitionDuration={0}
      polygonLabel={(c) => `<span class="globe-tip">${(c as Country).properties.name}</span>`}
      pointsData={visits}
      pointLat={(v) => (v as Visit).lat}
      pointLng={(v) => (v as Visit).lon}
      pointColor={(v) => ((v as Visit).id === selectedId ? PIN_SELECTED : PIN)}
      pointAltitude={(v) => ((v as Visit).id === selectedId ? 0.09 : 0.05)}
      pointRadius={(v) => ((v as Visit).id === selectedId ? 0.55 : 0.4)}
      pointsTransitionDuration={reducedMotion ? 0 : 250}
      pointLabel={(v) => `<span class="globe-tip">${(v as Visit).place}, ${(v as Visit).country}</span>`}
      onPointClick={(v) => onSelect((v as Visit).id)}
      ringsData={selected ? [selected] : []}
      ringLat={(v) => (v as Visit).lat}
      ringLng={(v) => (v as Visit).lon}
      ringColor={() => (t: number) => `rgba(255, 216, 138, ${Math.max(0, 0.75 - t)})`}
      ringMaxRadius={3.5}
      ringPropagationSpeed={reducedMotion ? 0 : 1.6}
      ringRepeatPeriod={900}
      labelsData={visits}
      labelLat={(v) => (v as Visit).lat}
      labelLng={(v) => (v as Visit).lon}
      labelText={(v) => plainLatin((v as Visit).place)}
      labelSize={(v) => ((v as Visit).id === selectedId ? 1.05 : 0.8)}
      labelDotRadius={0}
      labelAltitude={0.052}
      labelColor={() => "rgba(255, 255, 255, 0.95)"}
      labelResolution={2}
      labelsTransitionDuration={0}
      onLabelClick={(v) => onSelect((v as Visit).id)}
    />
  );
}
