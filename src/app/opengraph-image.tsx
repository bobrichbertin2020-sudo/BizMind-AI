// Share card shown when the site link is posted on WhatsApp, Facebook, X, LinkedIn…
import { ImageResponse } from "next/og";
import { BRAIN_PATHS } from "@/components/brand/logo";

export const alt = "BizMind AI — Your AI business advisor for Rwanda";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center",
          background: "radial-gradient(circle at 50% 42%, #dcfce7 0%, #f0fdf4 38%, #ffffff 72%)",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            width: 220, height: 220, borderRadius: 56, display: "flex", alignItems: "center", justifyContent: "center",
            background: "linear-gradient(135deg, #22c55e 0%, #15803d 100%)",
            boxShadow: "0 30px 60px rgba(21, 128, 61, 0.35)",
          }}
        >
          <svg width="140" height="140" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round">
            {BRAIN_PATHS.map((d) => <path key={d} d={d} />)}
          </svg>
        </div>
        <div style={{ display: "flex", marginTop: 44, fontSize: 92, fontWeight: 800, letterSpacing: -3, color: "#0f172a" }}>
          BizMind<span style={{ color: "#16a34a", marginLeft: 22 }}>AI</span>
        </div>
        <div style={{ display: "flex", marginTop: 12, fontSize: 38, color: "#475569" }}>
          Your AI business advisor for Rwanda
        </div>
      </div>
    ),
    size
  );
}
