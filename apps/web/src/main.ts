import { type Action, type Coord, type GameEvent, type GameState, applyAction, cardPlayability, createGame, getShipClass, queries } from "@kantai/core";
import { decide } from "@kantai/ai";
import { activeSummary, cardTargetTiles, needsBoardTarget, playAction } from "./ui/cards";
import { auraTiles, commanderSummary } from "./ui/commander";
import { buildGalleryState } from "./gallery";
import { Hud } from "./ui/hud";
import { type Selection, key, planFor, previewAt, resolveClick } from "./ui/interaction";
import { Log } from "./ui/log";
import { Overlay, type SetupPlayer } from "./ui/overlay";
import { renderUnitPanel } from "./ui/unitPanel";
import { GameView } from "./view3d/GameView";
import { PLAYER_SHAPES } from "./view3d/palette";

const el = (id: string) => document.getElementById(id)!;
const stage = el("stage");
const infoEl = el("info");
const hoverEl = el("hover");
const unitEl = el("unit");

const params = new URLSearchParams(location.search);
const GALLERY = params.has("gallery");
/** ?seed / ?debug / ?gallery のとき(?setup を付けると通常どおり)は、開始画面と手番交代の画面を省いて、すぐ遊べる状態にする(検証用) */
const QUICK = (GALLERY || params.has("seed") || params.has("debug")) && !params.has("setup");

/** ?ai=1,2,3 のとき、その番号(0 始まり)の席を CPU にする(検証用。開始画面を省く場合に使う) */
const AI_SEATS = new Set((params.get("ai") ?? "").split(",").filter(Boolean).map(Number));
/** ?n=2〜4 のとき、開始画面を省いた試合の人数(既定 4。検証用) */
const QUICK_N = Math.min(4, Math.max(2, Number(params.get("n")) || 4));
const defaultPlayers = (): SetupPlayer[] =>
  [0, 1, 2, 3].slice(0, QUICK_N).map((i) => ({ name: AI_SEATS.has(i) ? `CPU${i + 1}` : `P${i + 1}`, ai: AI_SEATS.has(i) }));
/** CPU の 1 手ごとの間隔(ms)。盤面の変化が目で追えるようにする */
const AI_STEP_MS = Number(params.get("aistep")) || 450;

function seedFromUrl(): number {
  const n = Number(params.get("seed"));
  return Number.isInteger(n) && n > 0 ? n : Math.floor(Math.random() * 9000) + 1;
}

let seed = seedFromUrl();
let state: GameState;
let sel: Selection = null;
let hoverTile: Coord | null = null;
/** 対象を選んでいる最中のカード(手札の ID)。盤面をクリックすると、そのマスを対象に出す */
let pendingCard: string | null = null;
/** 手番の持ち時間の締め切り(ms)。null = 時計は止まっている */
let deadline: number | null = null;

const view = new GameView(stage);
const overlay = new Overlay(el("overlay"));
const log = new Log(el("log"));
const hud = new Hud(el("bar"), el("shop"), el("toast"), (a) => userDispatch(a));
hud.onCardPick = pickCard;
hud.onTabChange = () => refreshHighlights();

const currentPid = () => queries.currentPlayerId(state);

// ------------------------------------------------------------ ゲームの開始・進行

/** 進行中の CPU 手番を識別する番号。ゲームを開始し直すと進み、古い CPU の続きは捨てられる */
let aiRun = 0;

function startGame(players: SetupPlayer[], newSeed: number): void {
  seed = newSeed;
  aiRun++;
  state = GALLERY
    ? buildGalleryState()
    : createGame({ seed, players: players.map((p) => ({ name: p.name, kind: p.ai ? ("ai" as const) : ("human" as const) })) }).state;
  sel = null;
  pendingCard = null;
  deadline = null;
  log.clear();
  view.setState(state);
  hud.setTimer(null);
  hoverEl.style.display = "none";
  renderAll();
  beginTurn();
}

/** 手番の開始: 母港へカメラを寄せ、(ホットシートなら)交代画面を出してから時計を動かす */
function beginTurn(): void {
  const cur = queries.getPlayer(state, currentPid());
  if (!GALLERY) view.focusOn(cur.hq.pos);
  if (cur.kind === "ai") return runAi();
  // 指揮官をまだ選んでいない人には、指揮官タブを開いておく
  if (!cur.commander && cur.commanderOffers.length > 0) hud.openTab("commander");
  if (QUICK) return startClock();
  overlay.showHandoff(state, startClock);
}

const isAiTurn = () => state.status === "playing" && queries.getPlayer(state, currentPid()).kind === "ai";

/** CPU の手番: 時計は止め、1 手ずつ間を置いて打つ(人が見て追えるように)。EndTurn で次の手番へ進む */
function runAi(): void {
  deadline = null;
  hud.setTimer(null);
  sel = null;
  renderAll();
  const run = aiRun;
  const pid = currentPid();
  let steps = 0;
  const step = () => {
    if (run !== aiRun || state.status !== "playing" || currentPid() !== pid) return;
    let action = decide(state, pid);
    if (++steps > 60) action = { type: "EndTurn", player: pid, reason: "manual" }; // 暴走の保険
    const err = dispatch(action);
    if (err) {
      dispatch({ type: "EndTurn", player: pid, reason: "manual" });
      return;
    }
    if (run === aiRun && state.status === "playing" && currentPid() === pid) {
      if (action.type === "MoveShip") view.focusOn(action.path[action.path.length - 1]!);
      setTimeout(step, AI_STEP_MS);
    }
  };
  setTimeout(step, AI_STEP_MS);
}

/** 人の操作(クリック・ショップ)。CPU の手番中は受け付けない */
function userDispatch(action: Action): string | null {
  if (isAiTurn()) return "CPU の手番です";
  return dispatch(action);
}

function startClock(): void {
  deadline = performance.now() + state.config.turnTimeSec * 1000;
}

setInterval(() => {
  if (deadline === null || state.status === "finished") return;
  const left = (deadline - performance.now()) / 1000;
  hud.setTimer(left);
  if (left <= 0) {
    deadline = null;
    hud.showMessage("時間切れ。手番を終了します", "error");
    dispatch({ type: "EndTurn", player: currentPid(), reason: "timeout" });
  }
}, 200);

/** 盤面(艦・鉱山・宝箱)が変わりうる行動か */
const CHANGES_BOARD = new Set<Action["type"]>(["MoveShip", "Attack", "Explore", "HQFire", "EndTurn", "UpgradeMine", "PlayCard", "AssignCommander", "CommanderSkill"]);

/** 行動を core に渡す。失敗したら理由の文字列を返す */
function dispatch(action: Action): string | null {
  const before = state;
  const r = applyAction(state, action);
  if (!r.ok) return r.error.message;
  state = r.state;
  log.addEvents(r.events, before, state);
  if (CHANGES_BOARD.has(action.type)) view.updateEntities(state);

  if (state.status === "finished") return finish(r.events);
  if (action.type === "EndTurn") {
    sel = null;
    pendingCard = null;
    hud.setPendingCard(null);
    beginTurn();
  } else if (sel?.kind === "ship" && !state.ships[sel.shipId]) sel = null; // 選択中の艦が沈んだ
  renderAll();
  return null;
}

function finish(events: GameEvent[]): null {
  deadline = null;
  hud.setTimer(null);
  sel = null;
  renderAll();
  const over = events.find((e) => e.type === "GameOver");
  overlay.showResult(state, over && over.type === "GameOver" ? over.reason : null, startSetup);
  return null;
}

// ------------------------------------------------------------ 表示の更新

function renderAll(): void {
  renderInfo();
  hud.render(state);
  refreshHighlights();
  renderUnit();
}

function renderInfo(): void {
  const cur = queries.getPlayer(state, currentPid());
  const { field, effects } = activeSummary(state);
  const cmdLine = commanderSummary(state, cur.id);
  infoEl.innerHTML = `<h1>戦艦カードバトル</h1>
    <div class="row">マップ seed <b>${seed}</b>(${state.players.length} 人)</div>
    <div class="row">手番 <b>${PLAYER_SHAPES[cur.id]} ${cur.name}</b></div>
    <div class="row">場 <b>${field ? esc(field) : "なし"}</b></div>
    ${cmdLine ? `<div class="row">指揮官 <b>${esc(cmdLine)}</b></div>` : ""}
    ${effects.length ? `<div class="row eff">効果 ${effects.map((e) => `<b>${esc(e)}</b>`).join(" ・ ")}</div>` : ""}`;
}

// ------------------------------------------------------------ カードの使用

/** 手札のカードが押された。対象を取らないカードはすぐ出し、盤面で選ぶカードは選択待ちにする */
function pickCard(cardId: string): string | null {
  if (isAiTurn()) return "CPU の手番です";
  const pid = currentPid();
  const p = cardPlayability(state, pid, cardId);
  if (!p) return "そのカードは手札にありません";
  if (p.reason) return p.reason;
  if (!needsBoardTarget(p.def)) {
    cancelCard();
    return userDispatch({ type: "PlayCard", player: pid, cardId });
  }
  if (pendingCard === cardId) {
    cancelCard();
    return null;
  }
  // 自艦を選んでいて、その艦が対象にできるなら、そのまま出す
  if (sel?.kind === "ship") {
    const ship = state.ships[sel.shipId];
    const direct = ship && playAction(state, pid, cardId, ship.pos);
    if (direct && p.def.target === "ownShip") return userDispatch(direct);
  }
  pendingCard = cardId;
  hud.setPendingCard(cardId);
  refreshHighlights();
  return null;
}

function cancelCard(): void {
  if (pendingCard === null) return;
  pendingCard = null;
  hud.setPendingCard(null);
  refreshHighlights();
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 選択に応じたハイライト: 選択=黄、移動=青緑、攻撃=赤、探索=橙 */
function refreshHighlights(): void {
  view.clearHighlights();
  const pid = currentPid();
  // 自分の機雷(持ち主にだけ見える)
  view.setHighlight("trap", Object.values(state.traps).filter((t) => t.owner === pid).map((t) => t.pos));
  if (pendingCard) {
    const tiles = [...cardTargetTiles(state, pid, pendingCard).values()].map((t) => ("tile" in t ? t.tile : state.ships[t.shipId]!.pos));
    view.setHighlight("card", tiles);
    return;
  }
  // 旗艦のオーラ: 指揮官タブを開いているとき、または旗艦を選んでいるとき
  const flagId = queries.getPlayer(state, pid).commander?.shipId;
  if (hud.currentTab === "commander" || (sel?.kind === "ship" && sel.shipId === flagId)) view.setHighlight("aura", auraTiles(state, pid));
  if (!sel) return;
  const pos = sel.kind === "ship" ? state.ships[sel.shipId]?.pos : sel.kind === "hq" ? queries.getPlayer(state, pid).hq.pos : sel.tile;
  if (pos) view.setHighlight("select", [pos]);
  const plan = planFor(state, pid, sel);
  const toCoords = (keys: Iterable<string>) => [...keys].map((k) => ({ x: Number(k.split(",")[0]), y: Number(k.split(",")[1]) }));
  view.setHighlight("move", [...plan.moves.values()].map((m) => m.pos));
  view.setHighlight("attack", toCoords(plan.attacks.keys()));
  view.setHighlight("explore", toCoords(plan.explores.keys()));
}

function renderUnit(): void {
  const pid = currentPid();
  const preview = previewAt(state, pid, sel, hoverTile);
  let name: string | null = null;
  if (preview && hoverTile) {
    const t = planFor(state, pid, sel).attacks.get(key(hoverTile))?.target;
    if (t) name = t.kind === "ship" ? (getShipClass(t.ship.classId)?.name ?? null) : `${state.players[t.owner]!.name}の母港`;
  }
  renderUnitPanel(unitEl, state, pid, sel, preview, name);
}

// ------------------------------------------------------------ マスの情報(ホバー)

const TERRAIN_NAMES = { sea: "海", shoal: "浅瀬", island: "島", hq: "母港", void: "盤外" } as const;
const KIND_NAMES = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" } as const;

function describeTile(t: Coord): string {
  const lines = [`(${t.x}, ${t.y}) ${TERRAIN_NAMES[state.map.terrain[t.y * state.map.size + t.x]!]}`];
  const owner = (id: number | null) => (id === null ? "中立" : `${PLAYER_SHAPES[id]} ${state.players[id]!.name}`);
  const mine = queries.mineAt(state, t);
  if (mine) lines.push(`${KIND_NAMES[mine.kind]} Lv${mine.level}・${owner(mine.owner)}${mine.capture ? `(${owner(mine.capture.by)}が占領中)` : ""}`);
  const chest = Object.values(state.chests).find((c) => c.pos.x === t.x && c.pos.y === t.y);
  if (chest) lines.push(`宝箱 T${chest.tier}${chest.opened ? "(開封済み)" : ""}`);
  const ship = queries.shipAt(state, t);
  if (ship) lines.push(`${getShipClass(ship.classId)?.name} HP ${ship.hp}・${owner(ship.owner)}`);
  const trap = Object.values(state.traps).find((tr) => tr.owner === currentPid() && tr.pos.x === t.x && tr.pos.y === t.y);
  if (trap) lines.push(`自分の機雷(${trap.damage} ダメージ)`);
  const hq = state.players.find((p) => p.hq.pos.x === t.x && p.hq.pos.y === t.y);
  if (hq) lines.push(`母港 HP ${hq.hq.hp}・${owner(hq.id)}`);
  return lines.join("<br>");
}

view.onHover((t) => {
  hoverTile = t;
  hoverEl.innerHTML = t ? describeTile(t) : "";
  hoverEl.style.display = t ? "" : "none";
  renderUnit();
});

// ------------------------------------------------------------ クリック・キー操作

view.onClick((t) => {
  if (state.status === "finished") return;
  if (isAiTurn()) return;
  const pid = currentPid();
  if (pendingCard) {
    const action = t ? playAction(state, pid, pendingCard, t) : null;
    if (!action) return hud.showMessage("そのマスには使えません(紫のマスを選んでください)");
    const err = userDispatch(action);
    if (err) hud.showMessage(err);
    else cancelCard();
    return;
  }
  const r = resolveClick(state, pid, sel, t);
  if (r.action) {
    const err = userDispatch(r.action);
    if (err) hud.showMessage(err);
    return;
  }
  sel = r.selection;
  const mine = sel?.kind === "tile" ? queries.mineAt(state, sel.tile) : undefined;
  hud.setSelectedMine(mine ? mine.id : null);
  refreshHighlights();
  renderUnit();
});

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.code === "Escape") {
    cancelCard();
    sel = null;
    hud.setSelectedMine(null);
    refreshHighlights();
    renderUnit();
  } else if (e.code === "KeyN" && QUICK) {
    seed += 1;
    history.replaceState(null, "", `?seed=${seed}`);
    startGame(defaultPlayers(), seed);
  }
});

function startSetup(): void {
  deadline = null;
  hud.setTimer(null);
  overlay.showSetup(seed, (players, s) => {
    overlay.hide();
    startGame(players, s);
  });
}

if (QUICK) startGame(defaultPlayers(), seed);
else {
  // 背景に仮のマップを出しておき、開始画面から始める
  startGame(defaultPlayers(), seed);
  startSetup();
}

// URL に ?debug を付けたときだけ、検証用にビューを公開する(ブラウザでの自動検証が使う)
if (params.has("debug")) {
  (window as unknown as { __kantai: unknown }).__kantai = { view, hud, get state() { return state; }, dispatch };
}
