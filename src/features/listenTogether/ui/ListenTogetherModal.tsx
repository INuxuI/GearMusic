import { useState } from "react";
import Dialog from "@/shared/ui/Dialog";
import { ToggleSwitch } from "@/shared/ui";
import { useTranslation } from "@/languages";
import { useModalStore } from "@/features/library/store/modalStore";
import { publishToRoom } from "../roomClient";
import { useListenTogetherStore } from "../store";
import type { RoomPermissions } from "../types";

export function ListenTogetherModal() {
  const open = useModalStore((state) => state.listenTogetherOpen);
  const close = useModalStore((state) => state.closeListenTogether);
  const { t } = useTranslation();
  const room = useListenTogetherStore();
  const [joinCode, setJoinCode] = useState("");
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const PERMISSION_LABELS: Array<{
    key: keyof RoomPermissions;
    label: string;
  }> = [
    { key: "skipNext", label: t("listenTogether.skipNext") },
    { key: "skipPrevious", label: t("listenTogether.skipPrevious") },
    { key: "playPause", label: t("listenTogether.playPause") },
    { key: "addToQueue", label: t("listenTogether.addToQueue") },
    { key: "playTrack", label: t("listenTogether.playTrack") },
  ];

  const sendAction = (
    action: "skipNext" | "skipPrevious" | "togglePlay" | "addToQueue",
  ) => {
    publishToRoom(room.code, {
      type: "action",
      from: room.clientId,
      name: room.name || "Invité",
      action,
    });
  };

  const copyCode = () => {
    void navigator.clipboard?.writeText(room.code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (!next ? close() : undefined)}
      maxWidth={420}
      className="p-[20px]"
    >
      <div className="flex flex-col gap-[16px] font-sans">
        <h2 className="m-0 text-[17px] font-[700] text-text-primary">
          {t("listenTogether.title")}
        </h2>

        {room.role === "off" ? (
          <>
            <p className="m-0 text-[13px] leading-[1.5] text-text-secondary">
              {t("listenTogether.create_room")} —{" "}
              {t("listenTogether.join_room")}
            </p>
            <button
              type="button"
              onClick={() => room.startHost(room.name || "Invité")}
              className="h-[40px] cursor-pointer rounded-[10px] border-0 bg-btn-primary-bg text-[14px] font-[600] text-btn-primary-text"
            >
              {t("listenTogether.create_room")}
            </button>
            <div className="flex gap-[8px]">
              <input
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value)}
                placeholder={t("listenTogether.code_placeholder")}
                className="h-[38px] min-w-0 flex-1 rounded-[9px] border border-border-primary bg-fill px-[10px] text-[13px] text-text-primary outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (joinCode.trim())
                    room.startGuest(joinCode, room.name || "Invité");
                }}
                className="h-[38px] cursor-pointer rounded-[9px] border-0 bg-fill-hover px-[14px] text-[13px] font-[600] text-text-primary"
              >
                {t("listenTogether.join_room")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-[10px] rounded-[12px] bg-fill-subtle p-[12px]">
              <div>
                <p className="m-0 text-[11px] uppercase tracking-wide text-text-tertiary">
                  {t("listenTogether.room_code")}
                </p>
                <p className="m-0 mt-[2px] text-[20px] font-[700] tracking-wide text-text-primary">
                  {room.code}
                </p>
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="cursor-pointer rounded-[9px] border-0 bg-fill-hover px-[12px] py-[8px] text-[12px] font-[600] text-text-primary"
              >
                {copied ? t("listenTogether.copied") : t("listenTogether.copy")}
              </button>
            </div>

            <p className="m-0 text-[12px] text-text-tertiary">
              {room.role === "host"
                ? t("listenTogether.host")
                : t("listenTogether.guest")}{" "}
              ·{" "}
              {room.connected
                ? t("listenTogether.connected")
                : t("listenTogether.connecting")}{" "}
              · {room.listeners.length + 1} {t("listenTogether.people")}
            </p>
            {room.activity ? (
              <p className="m-0 rounded-[9px] bg-fill p-[10px] text-[12px] text-text-secondary">
                {room.activity}
              </p>
            ) : null}

            {room.role === "host" ? (
              <div className="flex flex-col gap-[6px]">
                <p className="m-0 text-[13px] font-[600] text-text-primary">
                  {t("listenTogether.permissions")}
                </p>
                {PERMISSION_LABELS.map(({ key, label }) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-[10px] py-[4px]"
                  >
                    <span className="text-[12.5px] text-text-secondary">
                      {label}
                    </span>
                    <ToggleSwitch
                      checked={room.permissions[key]}
                      onChange={(value) =>
                        room.setPermissions({ [key]: value })
                      }
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-[8px]">
                <button
                  type="button"
                  disabled={!room.permissions.skipNext}
                  onClick={() => sendAction("skipNext")}
                  className="h-[34px] cursor-pointer rounded-[9px] border-0 bg-fill-hover px-[12px] text-[12px] font-[600] text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("listenTogether.next")}
                </button>
                <button
                  type="button"
                  disabled={!room.permissions.skipPrevious}
                  onClick={() => sendAction("skipPrevious")}
                  className="h-[34px] cursor-pointer rounded-[9px] border-0 bg-fill-hover px-[12px] text-[12px] font-[600] text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("listenTogether.previous")}
                </button>
                <button
                  type="button"
                  disabled={!room.permissions.playPause}
                  onClick={() => sendAction("togglePlay")}
                  className="h-[34px] cursor-pointer rounded-[9px] border-0 bg-fill-hover px-[12px] text-[12px] font-[600] text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("listenTogether.playPause")}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                room.leave();
                close();
              }}
              className="h-[36px] cursor-pointer rounded-[9px] border-0 bg-red-500/15 px-[12px] text-[12px] font-[600] text-red-400"
            >
              {t("listenTogether.leave")}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
