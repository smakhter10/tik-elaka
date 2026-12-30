import { normalizeRoomCode, ROOM_CODE } from "./rooms";

const RETURN_KEY = "tin-elaka.online-return";

export function onlineRoute(): { active: boolean; code: string } {
  const params = new URLSearchParams(window.location.search);
  const code = normalizeRoomCode(params.get("room") ?? "");
  return { active: params.get("online") === "1" || params.has("room"), code: ROOM_CODE.test(code) ? code : "" };
}

export function setOnlineRoute(active: boolean, code = "", mode?: "quick" | "room") {
  const url = new URL(window.location.href);
  if (active) url.searchParams.set("online", "1");
  else url.searchParams.delete("online");
  if (!active) url.searchParams.delete("matchmaking");
  else if (mode === "quick") url.searchParams.set("matchmaking", "1");
  else if (mode === "room") url.searchParams.delete("matchmaking");
  if (active && ROOM_CODE.test(code)) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  history.replaceState(history.state, "", url);
}

export function rememberOnlineReturn() {
  const quick = new URLSearchParams(window.location.search).has("matchmaking");
  try { sessionStorage.setItem(RETURN_KEY, onlineRoute().code || (quick ? "quick" : "1")); } catch { /* storage is optional */ }
}

export function finishOnlineReturn(): boolean {
  try {
    const pending = sessionStorage.getItem(RETURN_KEY);
    if (pending === "1" || pending === "quick" || (pending && ROOM_CODE.test(pending))) {
      sessionStorage.removeItem(RETURN_KEY);
      setOnlineRoute(true, pending, pending === "quick" ? "quick" : "room");
      return true;
    }
  } catch { /* storage is optional */ }
  return false;
}

export function clearOnlineReturn() {
  try { sessionStorage.removeItem(RETURN_KEY); } catch { /* storage is optional */ }
}

export function invitationUrl(code: string): string {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("room", code);
  return url.href;
}
