import { ImageResponse } from "next/og";

export const alt = "Setu: share files between devices over Wi-Fi";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 90,
        background: "#1A1A1B",
        color: "#F4F4F2",
      }}
    >
      <div style={{ display: "flex", fontSize: 140 }}>
        setu<span style={{ color: "#FFE600" }}>.</span>
      </div>
      <div style={{ display: "flex", fontSize: 46, marginTop: 20 }}>
        Share files between your devices over Wi-Fi
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 34,
          marginTop: 30,
          color: "#A8A8A5",
        }}
      >
        No app. No account. No cloud upload.
      </div>
    </div>,
    size,
  );
}
