"use client";

import dynamic from "next/dynamic";

export const Whiteboard = dynamic(() => import("./whiteboard-editor").then((module) => module.WhiteboardEditor), {
  ssr: false,
  loading: () => <p className="surface">Loading whiteboard…</p>,
});
