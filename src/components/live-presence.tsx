import { initials } from "@/lib/initials";
import { presenceColor, type LivePeer } from "@/lib/realtime-protocol";

const liveLabels = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  unavailable: "Live updates unavailable",
};

export function LivePresence({ status, peers }: { status: keyof typeof liveLabels; peers: LivePeer<unknown>[] }) {
  const users = [...new Map(peers.map(({ user }) => [user.id, user])).values()];
  return (
    <div className="board-presence">
      <span className="live-status" data-live-status={status} role="status"><i />{liveLabels[status]}</span>
      {status === "live" && (
        <div className="board-teammates" aria-label="Teammates on this board" role="list">
          {users.length ? users.slice(0, 5).map((user) => (
            <span className="live-avatar" key={user.id} title={user.name} style={{ backgroundColor: presenceColor(user.id) }} role="listitem" aria-label={`${user.name} online`}>
              {initials(user.name)}
            </span>
          )) : <span className="board-alone" role="listitem">Only you here</span>}
          {users.length > 5 && <span className="board-alone" role="listitem">+{users.length - 5}</span>}
        </div>
      )}
    </div>
  );
}
