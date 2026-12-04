/**
 * Solar position — the NOAA / SunCalc algorithm (Julian day → solar
 * mean anomaly → ecliptic longitude → declination / right ascension →
 * hour angle → azimuth + altitude). This is the standard calculation
 * behind NOAA's solar calculator; accurate to well under a degree,
 * which is all an hourly sun-position simulation needs.
 *
 * Azimuth convention here: degrees from TRUE north, clockwise
 * (0 = N, 90 = E, 180 = S, 270 = W). Altitude: degrees above the
 * horizon (negative = the sun is below it).
 */

/** The yard itself — Athens, AL 35613 (ZIP centroid). The planner's
 *  grid north is true north (plat bearing N 00°23′ E), so azimuths
 *  from this module land directly on the plan. */
export const YARD_LOCATION = { lat: 34.7777, lng: -86.9265 };

const rad = Math.PI / 180;
const dayMs = 1000 * 60 * 60 * 24;
const J1970 = 2440588;
const J2000 = 2451545;

/** Earth's axial tilt (obliquity of the ecliptic). */
const e = rad * 23.4397;

function toJulian(date: Date): number {
  return date.valueOf() / dayMs - 0.5 + J1970;
}

function toDays(date: Date): number {
  return toJulian(date) - J2000;
}

function rightAscension(l: number, b: number): number {
  return Math.atan2(
    Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e),
    Math.cos(l),
  );
}

function declination(l: number, b: number): number {
  return Math.asin(
    Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l),
  );
}

function solarMeanAnomaly(d: number): number {
  return rad * (357.5291 + 0.98560028 * d);
}

function eclipticLongitude(M: number): number {
  // Equation of center.
  const C =
    rad *
    (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  // Perihelion of Earth.
  const P = rad * 102.9372;
  return M + C + P + Math.PI;
}

function sunCoords(d: number): { dec: number; ra: number } {
  const M = solarMeanAnomaly(d);
  const L = eclipticLongitude(M);
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function siderealTime(d: number, lw: number): number {
  return rad * (280.16 + 360.9856235 * d) - lw;
}

/** SunCalc's azimuth: measured from south, westward. */
function azimuthFromSouth(H: number, phi: number, dec: number): number {
  return Math.atan2(
    Math.sin(H),
    Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi),
  );
}

function altitudeRad(H: number, phi: number, dec: number): number {
  return Math.asin(
    Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H),
  );
}

/**
 * The sun's position at `date` for an observer at (`lat`, `lng`).
 * Returns azimuth in degrees from true north, clockwise, normalized
 * to [0, 360), and altitude in degrees above the horizon.
 */
export function sunPosition(
  date: Date,
  lat: number,
  lng: number,
): { azimuth: number; altitude: number } {
  const lw = rad * -lng;
  const phi = rad * lat;
  const d = toDays(date);
  const c = sunCoords(d);
  const H = siderealTime(d, lw) - c.ra;

  // SunCalc azimuth is from south, westward; +180° re-bases it to
  // from north, clockwise.
  const azDeg = (azimuthFromSouth(H, phi, c.dec) / rad + 180) % 360;
  return {
    azimuth: (azDeg + 360) % 360,
    altitude: altitudeRad(H, phi, c.dec) / rad,
  };
}
