import { useState } from "react";
import { Hand, Mic, Search, Users, UserX } from "lucide-react";
import UserAvatar from "./UserAvatar";
import EmptyState from "./EmptyState";
import ConfirmAction from "./ConfirmAction";

const modes = {
  active: { action: "Kick", description: "They will need to be unbanned before they can rejoin.", icon: Users, empty: "Waiting for students", help: "Share the classroom code to get started." },
  requests: { action: "Remove", description: "They can request another turn.", icon: Hand, empty: "No pending requests", help: "Raised hands will appear here in order." },
  banned: { action: "Unban", description: "They will be able to rejoin the classroom.", icon: UserX, empty: "Nobody is banned", help: "Students removed from the room will appear here." },
};
const displayName = (person) => person.name || person.email || "Student";

export default function ParticipantList({ participants, speaker, mode, onAction, onGrant }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const target = participants.find((p) => p.uid === selected);
  // If a student leaves or withdraws, a later request needs fresh consent.
  if (selected !== null && !target) setSelected(null);
  const config = modes[mode];
  const query = search.trim().toLowerCase();
  const rows = participants
    .map((person, i) => ({ person, position: i + 1 }))
    .filter(({ person }) => [displayName(person), person.email].some((text) => text?.toLowerCase().includes(query)));

  if (mode === "active") {
    rows.sort(({ person: a }, { person: b }) =>
      Number(b.uid === speaker?.uid) - Number(a.uid === speaker?.uid)
      || displayName(a).localeCompare(displayName(b)),
    );
  }

  return (
    <>
      <label className="relative mb-3 block">
        <Search aria-hidden size={17} className="absolute top-3 left-3 text-muted-foreground" />
        <input
          type="search"
          aria-label="Search students"
          placeholder="Search by name or email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full rounded-lg border border-input bg-background py-2.5 pr-3 pl-10 text-sm placeholder:text-muted-foreground"
        />
      </label>
      <div className="custom-scrollbar min-h-52 flex-1 overflow-y-auto">
        {rows.length > 0 ? (
          <ul className="divide-y divide-border">
            {rows.map(({ person, position }) => {
              const name = displayName(person);
              const speaking = person.uid === speaker?.uid;
              return (
                <li key={person.uid} className="flex flex-wrap items-center gap-2 py-3">
                  {mode === "requests" ? (
                    <span className="text-sm font-medium text-muted-foreground tabular-nums" aria-label={`Queue position ${position}`}>
                      #{position}
                    </span>
                  ) : (
                    <UserAvatar src={person.picture} name={name} className="size-9 rounded-full object-cover" />
                  )}
                  <div className="min-w-24 flex-1">
                    <div className="flex items-center gap-1 text-sm font-semibold">
                      {speaking && <Mic size={15} aria-label="Has the floor" className="shrink-0 text-emerald-600 dark:text-emerald-400" />}
                      <span className="truncate" title={name}>{name}</span>
                    </div>
                    {person.name && person.email && <p className="truncate text-xs text-muted-foreground" title={person.email}>{person.email}</p>}
                  </div>
                  <div className="ml-auto flex gap-1 text-sm font-medium">
                    {mode === "requests" && (
                      <button type="button" onClick={() => onGrant(person.uid)} className="min-h-10 rounded-lg bg-primary px-3 text-background" aria-label={`Grant floor to ${name}`}>
                        Grant
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`${config.action} ${name}`}
                      onClick={() => setSelected(person.uid)}
                      className="min-h-10 rounded-lg px-2 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      {config.action}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : query ? (
          <EmptyState icon={Search} title="No matches" message="Try a different name or email." />
        ) : (
          <EmptyState icon={config.icon} title={config.empty} message={config.help} />
        )}
      </div>

      {target && (
        <ConfirmAction
          title={`${config.action} ${displayName(target)}?`}
          message={config.description}
          label={config.action}
          onClose={() => setSelected(null)}
          onConfirm={() => {
            onAction(target.uid);
            setSelected(null);
          }}
        />
      )}
    </>
  );
}
