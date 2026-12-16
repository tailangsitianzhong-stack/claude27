/**
 * 戦場の霧(M6): 見失った敵艦の「最後に見た位置」を覚えておく(docs/m6-fog.md §7)。
 * 画面側だけの記憶で、ルールには関わらない。見る人(席)ごとに 1 つ持つ。
 *
 * - 見えている敵艦は、位置を毎回覚え直す。
 * - 見えなくなったら、最後に見た位置に影(Ghost)を残す。移動のイベントで霧に消えた艦は、見えていた最後のマス。
 * - 影は、その艦がまた見えたら消える。見えないままでも、見る人の手番が 2 回過ぎたら消える。
 * - 目の前で沈んだ艦・脱落した人の艦は影にしない。
 */
import type { Coord, GameEvent, GameState, PlayerId } from "@kantai/core";

export interface Ghost {
  id: string;
  classId: string;
  owner: PlayerId;
  pos: Coord;
  /** 見失ってから過ぎた、見る人の手番の数(0 = まだ同じ手番) */
  age: number;
}

/** 影が残る、見る人の手番の数 */
export const GHOST_TURNS = 2;

interface Seen {
  classId: string;
  owner: PlayerId;
  pos: Coord;
  /** 見失ったときの ownTurns。見えている間は null */
  lostAt: number | null;
}

export class FogMemory {
  private seen = new Map<string, Seen>();
  /** 見る人の手番が何回始まったか */
  private ownTurns = 0;

  constructor(readonly viewer: PlayerId) {}

  /** 1 手ごとに、見る人に見えている盤面と、見る人に届いたイベントを渡す */
  observe(view: GameState, events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type === "TurnStarted" && e.player === this.viewer) this.ownTurns++;
      else if (e.type === "ShipMoved") {
        const m = this.seen.get(e.shipId);
        const last = e.path[e.path.length - 1];
        if (m && last) m.pos = { ...last };
      } else if (e.type === "ShipSunk") this.seen.delete(e.shipId);
      else if (e.type === "PlayerEliminated") for (const [id, m] of this.seen) if (m.owner === e.player) this.seen.delete(id);
    }
    for (const s of Object.values(view.ships)) {
      if (s.owner === this.viewer) continue;
      this.seen.set(s.id, { classId: s.classId, owner: s.owner, pos: { ...s.pos }, lostAt: null });
    }
    for (const [id, m] of this.seen) {
      if (view.ships[id]) continue;
      if (m.lostAt === null) m.lostAt = this.ownTurns;
      // 見失った手番の後、見る人の手番を GHOST_TURNS 回見せたら消す
      else if (this.ownTurns > m.lostAt + GHOST_TURNS) this.seen.delete(id);
    }
  }

  /** いま出す影(見えている艦と同じマスのものは出さない) */
  ghosts(view: GameState): Ghost[] {
    const taken = new Set(Object.values(view.ships).map((s) => `${s.pos.x},${s.pos.y}`));
    const out: Ghost[] = [];
    for (const [id, m] of this.seen) {
      if (m.lostAt === null || view.ships[id] || taken.has(`${m.pos.x},${m.pos.y}`)) continue;
      out.push({ id, classId: m.classId, owner: m.owner, pos: { ...m.pos }, age: this.ownTurns - m.lostAt });
    }
    return out;
  }
}
