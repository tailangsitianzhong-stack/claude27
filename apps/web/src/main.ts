import {
  type Coord,
  type GameState,
  attackableTargets,
  createGame,
  getShipClass,
  queries,
  reachableTiles,
  shipUnit,
} from "@kantai/core";
import { GameView } from "./view3d/GameView";
import { buildGalleryState } from "./gallery";
import { PLAYER_SHAPES } from "./view3d/palette";

const stage = document.getElementById("stage")!;
const infoEl = document.getElementById("info")!;
const hoverEl = document.getElementById("hover")!;

function seedFromUrl(): number {
  const n = Number(new URLSearchParams(location.search).get("seed"));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

const GALLERY = new URLSearchParams(location.search).has("gallery");
let seed = seedFromUrl();
let state: GameState;
let selected: Coord | null = null;
const view = new GameView(stage);

function newGame(): void {
  state = GALLERY
    ? buildGalleryState()
    : createGame({ seed, players: [0, 1, 2, 3].map((i) => ({ name: `P${i + 1}`, kind: "human" as const })) }).state;
  selected = null;
  view.setState(state);
  renderInfo();
  hoverEl.textContent = "";
  hoverEl.style.display = "none";
}

function renderInfo(): void {
  const cur = queries.getPlayer(state, queries.currentPlayerId(state));
  infoEl.innerHTML = `<h1>戦艦カードバトル</h1>
    <div class="row">マップ seed <b>${seed}</b>(${state.players.length} 人)</div>
    <div class="row">ラウンド <b>${state.round}</b> / ${state.config.roundLimit}</div>
    <div class="row">手番 <b>${PLAYER_SHAPES[cur.id]} ${cur.name}</b></div>`;
}

const TERRAIN_NAMES = { sea: "海", shoal: "浅瀬", island: "島", hq: "母港" } as const;
const KIND_NAMES = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" } as const;

function describeTile(t: Coord): string {
  const lines = [`(${t.x}, ${t.y}) ${TERRAIN_NAMES[state.map.terrain[t.y * state.map.size + t.x]!]}`];
  const owner = (id: number | null) => (id === null ? "中立" : `${PLAYER_SHAPES[id]} ${state.players[id]!.name}`);
  const mine = queries.mineAt(state, t);
  if (mine) lines.push(`${KIND_NAMES[mine.kind]} Lv${mine.level}・${owner(mine.owner)}`);
  const chest = Object.values(state.chests).find((c) => c.pos.x === t.x && c.pos.y === t.y);
  if (chest) lines.push(`宝箱 T${chest.tier}${chest.opened ? "(開封済み)" : ""}`);
  const ship = queries.shipAt(state, t);
  if (ship) lines.push(`${getShipClass(ship.classId)?.name} HP ${ship.hp}・${owner(ship.owner)}`);
  const hq = state.players.find((p) => p.hq.pos.x === t.x && p.hq.pos.y === t.y);
  if (hq) lines.push(`母港 HP ${hq.hq.hp}・${owner(hq.id)}`);
  return lines.join("<br>");
}

view.onHover((t) => {
  hoverEl.innerHTML = t ? describeTile(t) : "";
  hoverEl.style.display = t ? "" : "none";
});

/** クリックで選択。艦を選ぶと、移動できるマス(青)と撃てる相手(赤)を見せる(ハイライト層の動作確認を兼ねる) */
view.onClick((t) => {
  view.clearHighlights();
  selected = t && !(selected && selected.x === t.x && selected.y === t.y) ? t : null;
  if (!selected) return;
  view.setHighlight("select", [selected]);
  const ship = queries.shipAt(state, selected);
  if (ship) {
    view.setHighlight("move", reachableTiles(state, ship.id).map((r) => r.pos));
    view.setHighlight(
      "attack",
      attackableTargets(state, shipUnit(ship)).map((x) => (x.target.kind === "ship" ? x.target.ship.pos : state.players[x.target.owner]!.hq.pos)),
    );
  }
});

window.addEventListener("keydown", (e) => {
  if (e.code !== "KeyN" || e.repeat) return;
  seed += 1;
  history.replaceState(null, "", `?seed=${seed}`);
  newGame();
});

newGame();

// URL に ?debug を付けたときだけ、検証用にビューを公開する(ブラウザでの自動検証が使う)
if (new URLSearchParams(location.search).has("debug")) {
  (window as unknown as { __kantai: unknown }).__kantai = { view, get state() { return state; } };
}
