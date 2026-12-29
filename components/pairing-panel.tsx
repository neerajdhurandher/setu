"use client";

import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, QrCode, Radio } from "lucide-react";
import { useSharing } from "@/hooks/use-sharing";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/dialog";

export function QuietStatus({ children }: { children?: React.ReactNode }) {
  const { devices, selfId, status, mode } = useSharing();
  if (devices.some((device) => device.id !== selfId)) return null;
  return (
    <div
      className={`pairing-status ${status === "online" ? "online" : ""}`}
      role="status"
    >
      <Radio size={22} strokeWidth={1.5} />
      <h3>
        {status === "online"
          ? "A little quiet around here"
          : "Finding your network"}
      </h3>
      <p>
        {status === "online"
          ? "No other devices connected yet"
          : mode === "public"
            ? "Connecting to the pairing server"
            : "Connecting to your local host"}
      </p>
      {children}
    </div>
  );
}

export function PairingPanel({ compact = false }: { compact?: boolean }) {
  const {
    addresses,
    preferences,
    transport,
    notify,
    mode,
    roomExpiresAt,
    isRoomOwner,
    createRoom,
    leaveRoom,
  } = useSharing();
  const [selectedAddress, setSelectedAddress] = useState("");
  const address = addresses.includes(selectedAddress)
    ? selectedAddress
    : addresses[0] || "";
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  const CopyIcon = copied ? Check : Copy;

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  async function copyAddress() {
    try {
      if (!navigator.clipboard)
        throw new Error(
          "Clipboard access requires HTTPS or localhost in this browser.",
        );
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
      notify(
        mode === "public"
          ? "Invite link copied. Share it only with people you trust."
          : "Wi-Fi address copied.",
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not copy address.",
        "error",
      );
    }
  }

  if (mode === "public")
    return (
      <div className={`pairing-panel ${compact ? "compact" : ""}`}>
        {compact && roomExpiresAt ? (
          <QuietStatus />
        ) : (
          <h3 className="pairing-title">
            {roomExpiresAt ? "Add a device" : "You're not in a room"}
          </h3>
        )}
        {roomExpiresAt && address ? (
          <>
            <div className="qr-frame">
              <QRCodeSVG
                value={address}
                size={compact ? 112 : 192}
                marginSize={1}
                title="Join this private Setu room"
              />
            </div>
            <div className="pairing-details">
              <p className="muted">
                {compact && (
                  <>
                    Connect both devices to the same Wi-Fi.
                    <br />
                  </>
                )}
                Scan with the other device, or send it the link.
              </p>
              <Button className="invite-button" onClick={copyAddress}>
                <CopyIcon size={14} /> Copy invite link
              </Button>
              <p className="muted">
                Link works until{" "}
                {new Date(roomExpiresAt).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </p>
              {!compact && (
                <>
                  <ol className="pairing-steps">
                    <li>Connect both devices to the same Wi-Fi.</li>
                    <li>Scan this QR code or open the invite link.</li>
                    <li>Choose the other device and approve incoming files.</li>
                  </ol>
                  <p className="connection-note">
                    Files, text and clipboard travel directly between browsers
                    over encrypted WebRTC. Oracle handles pairing only. No cloud
                    file relay is used. Guest Wi-Fi isolation can prevent a
                    direct connection. Anyone with this invitation can join
                    until it expires.
                  </p>
                </>
              )}
              <button
                type="button"
                className="room-exit"
                onClick={() => {
                  void leaveRoom().catch((error: Error) =>
                    notify(error.message, "error"),
                  );
                }}
              >
                {isRoomOwner ? "Close room for everyone" : "Leave room"}
              </button>
            </div>
          </>
        ) : (
          <div className="pairing-details">
            <p className="muted">Create a room to connect another device.</p>
            <Button
              className="invite-button"
              onClick={() => {
                void createRoom().catch((error: Error) =>
                  notify(error.message, "error"),
                );
              }}
            >
              Create new room
            </Button>
          </div>
        )}
      </div>
    );
  return (
    <div className={`pairing-panel ${compact ? "compact" : ""}`}>
      {compact ? (
        <QuietStatus />
      ) : (
        <h3 className="pairing-title">Your Wi-Fi address</h3>
      )}
      <div className="qr-frame">
        {address ? (
          <QRCodeSVG
            value={address}
            size={compact ? 112 : 192}
            marginSize={1}
            level="M"
            bgColor="#ffffff"
            fgColor="#1a1a1b"
            title="Join this Setu session"
          />
        ) : (
          <QrCode size={compact ? 54 : 120} strokeWidth={1} />
        )}
      </div>
      <div className="pairing-details">
        <div className="eyebrow">YOUR LOCAL SESSION</div>
        <span className="muted">
          {preferences.pin ? "PIN-protected room" : "Open local room"}
        </span>
        {addresses.length > 1 && !compact && (
          <select
            aria-label="Network interface"
            value={address}
            onChange={(event) => setSelectedAddress(event.target.value)}
          >
            {addresses.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        )}
        <div className="pairing-address">
          <code title={address || undefined}>
            {address
              ? address.replace("http://", "")
              : "No LAN address detected"}
          </code>
          <Tip label="Copy Wi-Fi address">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copy Wi-Fi address"
              disabled={!address}
              onClick={copyAddress}
            >
              <CopyIcon size={14} />
            </Button>
          </Tip>
        </div>
        {compact && (
          <p className="muted">Connect both devices to the same Wi-Fi.</p>
        )}
        {!compact && (
          <>
            <ol className="pairing-steps">
              <li>Join the same Wi-Fi.</li>
              <li>Scan this code or open the address.</li>
              <li>
                {preferences.pin
                  ? "Enter the same room PIN in Settings."
                  : "Keep both browser tabs open."}
              </li>
            </ol>
            <p className="connection-note">
              {transport === "https"
                ? "HTTPS protects this connection."
                : "HTTP is not encrypted. Use a trusted network."}{" "}
              A room PIN isolates discovery; it does not encrypt files. Avoid
              guest-network isolation and allow Node.js incoming connections in
              the host firewall.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
