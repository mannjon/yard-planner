"use client";

import { COMPONENTS } from "@/lib/catalog";
import { ComponentIcon } from "./icons";

// ---------------------------------------------------------------------------
// Plants drawer. Rules (user-approved, do not improvise):
//  - 25% of screen width, solid 90% black, ONE column.
//  - Tiles are ICON-ONLY: no names or labels anywhere.
//  - Tile list is a plain native scroll box — the only scroller in the app.
//  - Drag-out is decided in the first few pixels: sideways movement starts
//    a drag-out; vertical movement scrolls the list.
// The Planner owns the drag state; the drawer only reports tile presses.
// ---------------------------------------------------------------------------

export interface TileDragStart {
  type: string;
  pointerId: number;
  startX: number;
  startY: number;
}

export function Drawer({
  open,
  onOpen,
  onClose,
  onTilePress,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onTilePress: (start: TileDragStart, e: React.PointerEvent) => void;
}) {
  if (!open) {
    // Closed: slim chevron pull tab on the left edge, no text.
    return (
      <button
        data-ui
        aria-label="Open components"
        onClick={onOpen}
        className="absolute left-0 top-1/2 z-30 flex h-16 w-5 -translate-y-1/2 items-center justify-center rounded-r-[5px] bg-black/90 text-white/70"
        style={{ touchAction: "none" }}
      >
        <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 2l6 6-6 6" />
        </svg>
      </button>
    );
  }

  return (
    <>
      {/* Backdrop: tap on the yard side closes the drawer. */}
      <div data-ui className="absolute inset-0 z-20" onPointerDown={onClose} />
      <div
        data-ui
        className="absolute inset-y-0 left-0 z-30 flex flex-col bg-black/90"
        style={{ width: "25%" }}
      >
        <button
          aria-label="Close"
          onClick={onClose}
          className="mx-auto mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] text-white/70"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="2" fill="none">
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        </button>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-20 pt-1"
          style={{ touchAction: "pan-y" }}
        >
          <div className="flex flex-col items-center gap-2">
            {COMPONENTS.map((c) => (
              <div
                key={c.type}
                role="button"
                aria-label={c.type}
                className="flex aspect-square w-full max-w-[72px] cursor-grab items-center justify-center rounded-[5px] text-[#1a1a1a]"
                style={{
                  // 65% gray tile, thin 25% gray border, hard 3px shadow
                  // (0 blur, below+right) in 90% gray.
                  backgroundColor: "rgba(115,115,115,0.65)",
                  border: "1px solid rgba(140,140,140,0.25)",
                  boxShadow: "3px 3px 0 0 rgba(26,26,26,0.9)",
                  touchAction: "pan-y",
                }}
                onPointerDown={(e) => {
                  onTilePress(
                    { type: c.type, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY },
                    e,
                  );
                }}
              >
                <ComponentIcon type={c.type} size={34} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
