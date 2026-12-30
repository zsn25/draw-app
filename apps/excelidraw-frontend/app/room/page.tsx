"use client";
import React, { useEffect, useState } from "react";
import axios from "axios";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AI_ENABLED, getBackendUrl, getCanvasPath } from "@/config";
import { recentBoards, rememberBoard, type RecentBoard } from "@/lib/recentBoards";
import { plainButton, primaryButton } from "@/component/styles";
import { inputClass, PageCard, Problem, problemOf } from "@/component/PageCard";
import { SignOutButton } from "@/component/SignOutButton";

export default function Rooms() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [wantedRoom, setWantedRoom] = useState("");
  const [createProblem, setCreateProblem] = useState("");
  const [joinProblem, setJoinProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<RecentBoard[]>([]);
  useEffect(() => {
    if (localStorage.getItem("authToken")) setRecent(recentBoards());
  }, []);

  const createRoom = async () => {
    setCreateProblem("");
    if (!name.trim()) {
      setCreateProblem("Give the room a name first");
      return;
    }
    const token = localStorage.getItem("authToken");
    if (!token) {
      router.push("/signin?next=%2Froom");
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(`${getBackendUrl()}/room`, { name }, { headers: { Authorization: `Bearer ${token}` } });
      if (!data.roomId) throw new Error(data.message ?? "Couldn't create the room. Please try again.");
      rememberBoard(String(data.roomId), name.trim());
      router.push(getCanvasPath(data.roomId));
    } catch (error) {
      setCreateProblem(problemOf(error));
      setBusy(false);
    }
  };

  const joinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinProblem("");
    const wanted = wantedRoom.trim();
    if (!wanted) {
      setJoinProblem("Enter the room's name or number");
      return;
    }
    try {
      const { data } = await axios.get(`${getBackendUrl()}/room/${encodeURIComponent(wanted)}`);
      // Boards open by number. People see that number on the board, so it works here too.
      const roomId = data.roomId ?? (/^[1-9]\d*$/.test(wanted) ? wanted : undefined);
      if (roomId === undefined) {
        setJoinProblem(`There is no room called "${wanted}"`);
        return;
      }
      if (data.roomId) rememberBoard(String(roomId), wanted);
      router.push(getCanvasPath(roomId));
    } catch {
      setJoinProblem("Couldn't look up the room. Please try again.");
    }
  };

  return (
    <PageCard
      title="Pick up a pen"
      intro="Start a new board, or join one that someone shared with you."
      corner={<SignOutButton className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted hover:bg-hover hover:text-ink" />}
    >
      <div className="space-y-3">
        <label htmlFor="name" className="block text-sm font-medium">New board</label>
        <input
          id="name" type="text" className={inputClass} placeholder="Enter Room Name" value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !busy) createRoom(); }}
        />
        <Problem>{createProblem}</Problem>
        <button onClick={createRoom} disabled={busy} className={`${primaryButton} w-full`}>Create New Room</button>
      </div>

      <form onSubmit={joinRoom} className="mt-7 space-y-3 border-t border-line pt-6">
        <label htmlFor="roomId" className="block text-sm font-medium">Existing board</label>
        <input id="roomId" type="text" className={inputClass} placeholder="Enter room name or number" value={wantedRoom} onChange={(e) => setWantedRoom(e.target.value)} />
        <Problem>{joinProblem}</Problem>
        <button type="submit" className={`${plainButton} w-full`}>Join Room</button>
      </form>

      {recent.length > 0 && (
        <section className="mt-7 border-t border-line pt-6">
          <h2 className="mb-2 text-sm font-medium">Opened lately in this browser</h2>
          <ul className="-mx-3">
            {recent.map((board) => (
              <li key={board.id}>
                <Link href={getCanvasPath(board.id)} className="flex items-baseline justify-between gap-4 rounded-xl px-3 py-2.5 text-sm hover:bg-hover">
                  <span className="truncate font-medium">{board.name ?? `Room ${board.id}`}</span>
                  <span className="shrink-0 text-xs text-muted">{new Date(board.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {AI_ENABLED && <Link href="/ai-tools" className="mt-6 block text-center text-sm font-medium text-accent-ink underline underline-offset-2">Try the AI tools</Link>}
    </PageCard>
  );
}