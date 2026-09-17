import { ImageResponse } from "next/og";

export const alt = "Kelger — build models, explore connections, see systems change";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Static, generic artwork: no project data, authentication or provider calls.
export default function Image() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", background: "#ffffff", color: "#111111", display: "flex", padding: 64, flexDirection: "column", justifyContent: "space-between" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 24 }}>
        <span style={{ fontWeight: 700 }}>Kelger</span>
        <span style={{ color: "#4B4B4B", fontSize: 20 }}>UTC2704 · Systems Thinking</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
        <div style={{ display: "flex", flexDirection: "column", width: 630 }}>
          <div style={{ fontSize: 72, lineHeight: 1.08, fontWeight: 700, letterSpacing: -3 }}>See systems change.</div>
          <div style={{ fontSize: 26, color: "#4B4B4B", marginTop: 26 }}>Build models. Explore connections.</div>
        </div>
        <svg width="360" height="240" viewBox="0 0 360 240">
          <path d="M80 75 H265 V165 H80 Z" fill="none" stroke="#AFAFAF" strokeWidth="3" />
          <path d="M250 65 L265 75 L250 85 M95 155 L80 165 L95 175" fill="none" stroke="#111111" strokeWidth="3" />
          <rect x="20" y="40" width="120" height="70" rx="8" fill="#F5F5F5" stroke="#111111" strokeWidth="3" />
          <ellipse cx="265" cy="165" rx="70" ry="38" fill="#ffffff" stroke="#111111" strokeWidth="3" />
        </svg>
      </div>
      <div style={{ display: "flex", borderTop: "1px solid #D8D8D8", paddingTop: 22, fontSize: 19, color: "#4B4B4B" }}>A learning studio for systems modelling</div>
    </div>,
    size,
  );
}
