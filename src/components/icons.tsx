// Minimal stylized line icons, one per component type (24x24, stroke only).
// These are the placeholder set Jonathan will redesign later.

const P: Record<string, React.ReactNode> = {
  Tomato: (
    <>
      <circle cx="12" cy="14" r="6.5" />
      <path d="M12 7.5c0-2 1-3.5 3-4M12 7.5c-1.5-1-3.5-1-5 .5M12 7.5c.5-2-.5-3.5-2-4" />
    </>
  ),
  Pepper: (
    <>
      <path d="M9 8c-2 4-1 9 3 11 4-2 5-7 3-11-2-1-4-1-6 0Z" />
      <path d="M12 8c0-2.5 1.5-4 4-4.5" />
    </>
  ),
  Squash: (
    <>
      <ellipse cx="12" cy="15" rx="8" ry="5" />
      <path d="M12 10c0-3 2-5 5-5M7 13c2 1.5 8 1.5 10 0" />
    </>
  ),
  Zucchini: (
    <>
      <rect x="4" y="10" width="16" height="5" rx="2.5" transform="rotate(-18 12 12)" />
      <path d="M18 6.5c1.5-.5 2.5 0 3 1" />
    </>
  ),
  Cucumber: (
    <>
      <rect x="4" y="10" width="16" height="5" rx="2.5" transform="rotate(14 12 12)" />
      <path d="M8 10.5v4M12 11.5v4M16 10.5v4" />
    </>
  ),
  Corn: (
    <>
      <path d="M12 21V6" />
      <path d="M12 10C9 9 7 6.5 7 3.5 10 4 12 6.5 12 10ZM12 10c3-1 5-3.5 5-6.5C14 4 12 6.5 12 10ZM12 15c-3.5-.5-6-3-6.5-6.5C9 9.5 11.5 12 12 15ZM12 15c3.5-.5 6-3 6.5-6.5C15 9.5 12.5 12 12 15Z" />
    </>
  ),
  Sunflower: (
    <>
      <circle cx="12" cy="8" r="2.6" />
      <path d="M12 2.5v2M12 11.5v-2M6.5 8h2M15.5 8h2M8 4l1.4 1.4M16 4l-1.4 1.4M8 12l1.4-1.4M16 12l-1.4-1.4M12 11v10M12 16c-3 0-5-1.5-5.5-4 3 0 5 1.5 5.5 4ZM12 18c3 0 5-1.5 5.5-4-3 0-5 1.5-5.5 4Z" />
    </>
  ),
  "Shade Tree": (
    <>
      <circle cx="12" cy="8.5" r="5.5" />
      <path d="M12 14v7M12 17l-2.5-2M12 18.5l2.5-2" />
    </>
  ),
  "Fruit Tree": (
    <>
      <circle cx="12" cy="8.5" r="5.5" />
      <circle cx="9.5" cy="7" r="0.6" fill="currentColor" />
      <circle cx="14.5" cy="9.5" r="0.6" fill="currentColor" />
      <circle cx="11" cy="11" r="0.6" fill="currentColor" />
      <path d="M12 14v7" />
    </>
  ),
  "Berry Bush": (
    <>
      <path d="M5 15c0-4 3-7 7-7s7 3 7 7c0 1.5-1 2.5-2 2.5H7C6 17.5 5 16.5 5 15Z" />
      <circle cx="9" cy="13" r="0.7" fill="currentColor" />
      <circle cx="13" cy="11" r="0.7" fill="currentColor" />
      <circle cx="15" cy="15" r="0.7" fill="currentColor" />
      <path d="M12 18v3" />
    </>
  ),
  Herb: (
    <>
      <path d="M12 21v-8M12 13c0-3.5-2.5-6-6.5-6 0 4 2.5 6 6.5 6ZM12 13c0-3.5 2.5-6 6.5-6 0 4-2.5 6-6.5 6ZM12 10c0-3 0-5.5 0-7 2 1.5 2.5 4 0 7Z" />
    </>
  ),
  Flower: (
    <>
      <circle cx="12" cy="8" r="1.8" />
      <path d="M12 3.5a2 2 0 0 1 0 4.5 2 2 0 0 1 0-4.5ZM12 12.5a2 2 0 0 0 0-4.5 2 2 0 0 0 0 4.5ZM7.5 8a2 2 0 0 1 4.5 0 2 2 0 0 1-4.5 0ZM16.5 8a2 2 0 0 1-4.5 0 2 2 0 0 1 4.5 0ZM12 13v8M12 17c-2.5 0-4-1.2-4.5-3.5C10 13.5 11.5 14.7 12 17Z" />
    </>
  ),
  "Grass Clump": (
    <>
      <path d="M6 21c0-5-1-8-3-11M9 21c0-6 .5-10 3-14M12 21V5M15 21c0-6-.5-10-3-14M18 21c0-5 1-8 3-11" transform="translate(-1.5 0)" />
    </>
  ),
  Shrub: (
    <>
      <path d="M4 16c-1-4 2-7 5-6.5C10 6 15 5 17.5 8 21 9 21.5 14 19 16c-1 1.5-3 2-5 1.5-2 1-5 .5-6.5-.5C6 17 4.5 17 4 16Z" />
      <path d="M12 17.5V21" />
    </>
  ),
  Paver: (
    <>
      <rect x="5" y="5" width="14" height="14" rx="1.5" />
      <path d="M5 9.5h4M5 14.5h4M19 9.5h-4M19 14.5h-4" />
    </>
  ),
  "2x6 Board": (
    <>
      <rect x="3" y="9" width="18" height="6" />
      <path d="M3 12h18M7 9v6M17 9v6" />
    </>
  ),
  "U Shape": (
    <>
      <path d="M5 4v13M5 4h14M19 4v13" />
      <path d="M5 10.5h14" strokeDasharray="2.5 2.5" />
      <rect x="3" y="2.5" width="4" height="3" />
      <rect x="17" y="2.5" width="4" height="3" />
      <rect x="3" y="16" width="4" height="3" />
      <rect x="17" y="16" width="4" height="3" />
    </>
  ),
};

export function ComponentIcon({
  type,
  size = 24,
  strokeWidth = 1.5,
}: {
  type: string;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {P[type] ?? <circle cx="12" cy="12" r="7" />}
    </svg>
  );
}
