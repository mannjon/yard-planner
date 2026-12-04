/**
 * Compass dial: a small fixed overlay showing where true north sits
 * on screen right now, with the sun's bearing for the selected hour.
 *
 * `rotationDeg` is the screen direction of grid north, in degrees
 * clockwise from screen-up (Top view: exactly the view's rotation;
 * 3D: derived from the camera azimuth/elevation). The cardinal
 * letters and the sun dot live in a group rotated by that amount, so
 * N always points at grid north and the dot — placed inside the
 * group at the sun's azimuth — lands at its true screen bearing.
 *
 * Purely visual: pointer-events-none, it never intercepts a gesture.
 */
export function CompassDial({
  rotationDeg,
  sunAzimuth,
  sunAltitude,
}: {
  rotationDeg: number;
  sunAzimuth: number;
  sunAltitude: number;
}) {
  const C = 32; // center of the 64px dial
  const letterR = 21;
  const dotR = 26.5;
  const sunRad = (sunAzimuth * Math.PI) / 180;
  const sunX = C + dotR * Math.sin(sunRad);
  const sunY = C - dotR * Math.cos(sunRad);
  const up = sunAltitude >= 0;
  const letters: Array<{ ch: string; a: number; main?: boolean }> = [
    { ch: "N", a: 0, main: true },
    { ch: "E", a: 90 },
    { ch: "S", a: 180 },
    { ch: "W", a: 270 },
  ];
  return (
    <div
      className="pointer-events-none absolute right-2 bottom-2 z-30"
      aria-hidden="true"
      title="Compass — N is grid north"
    >
      <svg
        width="64"
        height="64"
        viewBox="0 0 64 64"
        className="block drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)]"
      >
        <circle
          cx={C}
          cy={C}
          r="30"
          fill="rgba(16,16,16,0.82)"
          stroke="#404040"
          strokeWidth="1"
        />
        <g transform={`rotate(${rotationDeg} ${C} ${C})`}>
          {letters.map(({ ch, a, main }) => {
            const t = (a * Math.PI) / 180;
            return (
              <text
                key={ch}
                x={C + letterR * Math.sin(t)}
                y={C - letterR * Math.cos(t)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={main ? 11 : 9}
                fontWeight={main ? 700 : 400}
                fill={main ? "#ffd98a" : "#a8a294"}
              >
                {ch}
              </text>
            );
          })}
          {/* Sun dot on the rim at the sun's azimuth. Filled while
              the sun is up; a hollow dim ring once it has set (or
              before it rises), still showing where it sits. */}
          <circle
            cx={sunX}
            cy={sunY}
            r="4"
            fill={up ? "#ffd76a" : "none"}
            stroke={up ? "#b8860b" : "#6e6a5e"}
            strokeWidth="1.2"
          />
        </g>
        <circle cx={C} cy={C} r="1.6" fill="#595959" />
      </svg>
    </div>
  );
}
