import { type Action, type CardInstanceId, type Coord, type GameEvent, type GameState, type NationId, type PlayerId, type Resources, NATION_IDS, applyAction, cardPlayability, createGame, getCardDef, eventsFor, getShipClass, getRefitDef, MEDALS, prematchOffers, queries, randomNation, redactChest, seesAll, visibleTiles, withoutHiddenShips } from "@kantai/core";
import { POLICY, decide, pickPrematchCommander, pickPrematchNation } from "@kantai/ai";
import { AI_STEP_MS as NET_STEP_MS, type SeatInfo, type ServerMsg, type Step, isRoomCode } from "@kantai/net";
import { NAME_KEY, OnlineClient, newRoomCode } from "./net/online";
import "./icons/icons.css";
import { icon, installSprite, installTooltips } from "./icons/index";
import { activeSummary, cardTargetTiles, needsBoardTarget, playAction } from "./ui/cards";
import { auraTiles, commanderSummary } from "./ui/commander";
import { buildGalleryState } from "./gallery";
import { Hud } from "./ui/hud";
import { type Selection, captureOffer, key, planFor, previewAt, resolveClick, threatTiles } from "./ui/interaction";
import { captureHtml, placePopup } from "./ui/capturePopup";
import { type EdgeTarget, edgeTargets, idleShips, placeOnEdge } from "./ui/edgeMarkers";
import { PLAYER_COLORS } from "./view3d/palette";
import { Log } from "./ui/log";
import { ChestRoulette } from "./ui/chestRoulette";
import { chestRevealFor } from "./ui/chestReveal";
import { Sfx, loadSound, saveSound } from "./view3d/effects/sfx";
import { cardFx } from "./view3d/effects/cardFx";
import { type MotionMode, MOTION_LABEL, MOTION_SCALE, loadMotion, nextMotion, saveMotion } from "./ui/motionSetting";
import { FogMemory } from "./ui/fogMemory";
import { Overlay, type SetupOptions, type SetupPlayer } from "./ui/overlay";
import { renderUnitPanel } from "./ui/unitPanel";
import { cleanName, gameKey, setShipName, shipNameOf } from "./ui/shipNames";
import { GameView, type ShipMove } from "./view3d/GameView";
import { PLAYER_SHAPES } from "./view3d/palette";

installSprite();
// 操作バー(スマホ): 絵 + 小さな 2〜3 文字
for (const [sel, id, label] of [
  ['[data-panel="sheet"]', "ui:menu", "メニュー"],
  ['[data-panel="info"]', "ui:info", "情報"],
  ["#tb-rot-l", "ui:rotl", ""],
  ["#tb-rot-r", "ui:rotr", ""],
  ["#tb-clear", "ui:clear", "解除"],
  ["#tb-end", "ui:endturn", "終了"],
] as const) {
  const b = document.querySelector(`#touchbar ${sel}`);
  if (b) b.innerHTML = icon(id, { size: 22, tip: false }) + (label ? `<span>${label}</span>` : "");
}
installTooltips();
const el = (id: string) => document.getElementById(id)!;
const stage = el("stage");
const infoEl = el("info");
const hoverEl = el("hover");
const unitEl = el("unit");
const captureEl = el("capture");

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
/** CPU の移動が見え終わってから次の手までの間(ms) */
const AI_AFTER_MOVE_MS = Math.min(AI_STEP_MS, 150);
/** オンラインで、見せる手がこれ以上溜まっていたら、移動を速めて追いつく */
const NET_CATCHUP_QUEUE = 2;
const NET_CATCHUP_SPEED = 2.5;

function seedFromUrl(): number {
  const n = Number(params.get("seed"));
  return Number.isInteger(n) && n > 0 ? n : Math.floor(Math.random() * 9000) + 1;
}

let seed = seedFromUrl();
/** 画面に出す盤面。ホットシートで霧があるときは、見る人(fogViewer)に見えない敵艦を除いたもの。オンラインではサーバの見え方 */
let state: GameState;
/** ホットシートの本当の盤面(行動の適用と CPU の判断に使う)。オンラインでは使わない */
let truth: GameState;
/** 霧の画面の主(ホットシート: いま操作している人、CPU の手番中は直前の人。人がいなければ null = 全部見える) */
let fogViewer: PlayerId | null = null;
/** 見失った敵艦の記憶(見る人ごと) */
const memories = new Map<PlayerId, FogMemory>();
/** ?fog を付けると、開始画面を省いた試合も霧ありにする(検証用) */
const QUICK_FOG = params.has("fog");
let sel: Selection = null;
let hoverTile: Coord | null = null;
/** 対象を選んでいる最中のカード(手札の ID)。盤面をクリックすると、そのマスを対象に出す */
let pendingCard: string | null = null;
/** 手番の持ち時間の締め切り(ms)。null = 時計は止まっている */
let deadline: number | null = null;
/** いま見せている移動のアニメーション(ホットシート。CPU はこれの終わりを待ってから次の手を打つ) */
let motion: Promise<void> = Promise.resolve();

/** 出来事のうち、艦の移動(画面で動かすもの) */
const movesIn = (events: readonly GameEvent[]): ShipMove[] =>
  events.flatMap((e) => (e.type === "ShipMoved" ? [{ shipId: e.shipId, from: e.from, path: e.path }] : []));

/** 移動のアニメーションが終わった: 動いていた艦の選択の表示を出し直す */
function afterMotion(): void {
  refreshHighlights();
  renderUnit();
}

/** 狭い画面(スマホ)か。CSS の @media と同じ条件。メニューは下の引き出し、情報は「情報」ボタンで開く */
const compactQuery = matchMedia("(max-width: 820px), (max-height: 520px)");
const COMPACT = () => compactQuery.matches;
/** 指で操作しているか(マウスがない)。攻撃は 2 回タップ(1 回目で予告ダメージ、2 回目で実行) */
const TOUCH = matchMedia("(pointer: coarse)").matches;
/** 狭い画面では、マスが指で押せる大きさになるように、最初から近づけておく */
const PHONE_ZOOM = 0.62;

const view = new GameView(stage);
/** 移動のアニメーションの設定(端末に覚える。「動きを減らす」の端末は既定でなし) */
let motionMode: MotionMode = loadMotion(localStorage, matchMedia("(prefers-reduced-motion: reduce)").matches);
view.motionScale = MOTION_SCALE[motionMode];
// ?anim=0 で瞬間移動、数を渡すと速さの倍率(検証用。設定より優先)
const ANIM_OVERRIDE = params.has("anim") ? Math.max(0, Number(params.get("anim")) || 0) : null;
if (ANIM_OVERRIDE !== null) view.motionScale = ANIM_OVERRIDE;
// 効果音(既定はオフ。端末に覚える)。鳴らすのは演出(GameView)の側
const sfx = new Sfx();
sfx.enabled = loadSound(localStorage);
view.sfx = (name, power) => sfx.play(name, power);
// 母港の陥落の帯(絵と文字)。演出の始まりに出して、数秒で消す
let fallTimer = 0;
view.onHqFall = (owner) => {
  const p = state.players[owner];
  if (!p) return;
  const banner = el("fall");
  banner.style.setProperty("--c", `#${PLAYER_COLORS[owner % 4]!.toString(16).padStart(6, "0")}`);
  banner.innerHTML = `${icon("map:hq", { size: 30 })}<span>${PLAYER_SHAPES[owner]} ${esc(p.name)} の母港が陥落</span>`;
  banner.classList.add("show");
  clearTimeout(fallTimer);
  fallTimer = window.setTimeout(() => banner.classList.remove("show"), 4200);
};
// カードを出した帯(docs/m14-card-effects.md の①): カードの絵・名前・出した人。相手・CPU のカードも出す
let castTimer = 0;
view.onCardCast = (player, defId) => {
  const p = state.players[player];
  const def = getCardDef(defId);
  if (!p || !def) return;
  const banner = el("cast");
  const tone = cardFx(defId).tone;
  banner.className = `cast${tone ? ` ${tone}` : ""}`;
  banner.style.setProperty("--c", `#${PLAYER_COLORS[player % 4]!.toString(16).padStart(6, "0")}`);
  banner.innerHTML = `${icon(`card:${defId}`, { size: 40, tip: false })}<span class="ct"><span class="who"><span class="shape">${PLAYER_SHAPES[player]}</span>${esc(p.name)}${def.kind === "field" ? " がフィールドを出した" : " がカードを使った"}</span><b>${esc(def.name)}</b></span>`;
  void banner.offsetWidth; // 続けて出たとき、出直しの動きを見せる
  banner.classList.add("show");
  clearTimeout(castTimer);
  castTimer = window.setTimeout(() => banner.classList.remove("show"), 1700);
};
// 勲章・改装の帯(M15): 艦の名前(自分の艦は付けた名前)・勲章/改装の絵と名前
view.onShipNote = (n) => {
  const p = state.players[n.player];
  const s = state.ships[n.shipId];
  const cls = s && getShipClass(s.classId);
  if (!p || !s || !cls) return;
  const nick = nickOf(s.id);
  const who = `${PLAYER_SHAPES[n.player]}${esc(p.name)}の${nick ? `「${esc(nick)}」` : esc(cls.name)}`;
  const banner = el("cast");
  banner.className = "cast medal";
  banner.style.setProperty("--c", `#${PLAYER_COLORS[n.player % 4]!.toString(16).padStart(6, "0")}`);
  if (n.kind === "medal") {
    const m = MEDALS[n.rank - 1]!;
    banner.innerHTML = `${icon(`medal:${m.id}`, { size: 40, tip: false })}<span class="ct"><span class="who">${who}が勲章を得た(撃沈 ${n.kills})</span><b>${esc(m.name)} ${esc(m.text)}</b></span>`;
  } else {
    const d = getRefitDef(n.refitId);
    banner.innerHTML = `${icon(`refit:${n.refitId}`, { size: 40, tip: false })}<span class="ct"><span class="who">${who}を改装した</span><b>${esc(d?.name ?? "")} ${esc(d?.text ?? "")}</b></span>`;
  }
  void banner.offsetWidth;
  banner.classList.add("show");
  clearTimeout(castTimer);
  castTimer = window.setTimeout(() => banner.classList.remove("show"), 1900);
};
// 効果音のボタン(いつも画面の隅に出す)。押した操作の中で音の準備をし、オンにした瞬間に試し音を鳴らす
const soundBtn = el("sound-btn");
function renderSound(): void {
  soundBtn.innerHTML = icon(sfx.enabled ? "ui:sound-on" : "ui:sound-off", { size: 26, tip: false });
  soundBtn.classList.toggle("on", sfx.enabled);
  soundBtn.setAttribute("aria-pressed", String(sfx.enabled));
}
function toggleSound(): void {
  const ready = sfx.setEnabled(!sfx.enabled);
  saveSound(localStorage, sfx.enabled);
  renderSound();
  if (sfx.enabled) void ready.then(() => sfx.play("hit", 0.8));
}
renderSound();
soundBtn.addEventListener("click", toggleSound);
// 宝箱のルーレット(開けた本人にだけ出す。docs/m10-chest-roulette.md)
const roulette = new ChestRoulette(el("roulette"));
/** ルーレットが止まるまで、開けた人の資源バー・手札の枚数・ログの更新を止める(結果の先ばれを防ぐ。docs §5-5) */
let hold: { pid: PlayerId; resources: Resources; hand: CardInstanceId[] } | null = null;
/** 資源バー・手札に出す state。止めている間は、開ける前の資源と手札に戻して見せる */
function hudState(): GameState {
  const h = hold;
  if (!h) return state;
  return { ...state, players: state.players.map((p) => (p.id === h.pid ? { ...p, resources: h.resources, hand: h.hand } : p)) };
}
/** 開けた人の画面にだけ出す。出したら true(ログの追加は閉じるまで遅らせるので、afterClose に任せる) */
function maybeRoulette(events: readonly GameEvent[], before: GameState, after: GameState, viewer: PlayerId | null, afterClose: () => void): boolean {
  const rv = chestRevealFor(events, before, after, viewer);
  if (!rv || viewer === null) return false;
  const p = before.players[viewer]!;
  void roulette.show(rv, {
    speed: Math.max(0.3, view.motionScale / 0.6),
    instant: view.motionScale <= 0,
    tick: () => sfx.play("tick"),
    landed: (rarity) => sfx.play(rarity === "SR" || rarity === "LR" ? "rare" : "win"),
    onClose: () => {
      hold = null;
      afterClose();
      renderAll();
    },
  });
  hold = { pid: viewer, resources: p.resources, hand: p.hand }; // show() は前のものを閉じて hold を外すので、その後に掛ける
  return true;
}
/** ほかの人が宝箱を開けたときは、種類だけ知らせる(中身は届いていない) */
function noticeChest(events: readonly GameEvent[], after: GameState, viewer: PlayerId | null): void {
  for (const e of events) {
    if (e.type !== "ChestOpened" || e.player === viewer) continue;
    const who = after.players[e.player];
    if (who) hud.showMessage(`${PLAYER_SHAPES[e.player]} ${who.name} が宝箱(T${e.tier})を開けた`, "ok");
  }
}
/** 実行中のルーレットを閉じて止めを外す(ゲームの開始し直しなど) */
function dropRoulette(): void {
  hold = null;
  roulette.close();
  hold = null;
}
const overlay = new Overlay(el("overlay"));
const log = new Log(el("log"));
const hud = new Hud(el("bar"), el("shop"), el("toast"), (a) => userDispatch(a));
hud.onCardPick = pickCard;
hud.onShipPick = (shipId) => {
  if (!state.ships[shipId]) return;
  sel = { kind: "ship", shipId };
  refreshHighlights();
  renderUnit();
};
hud.onTabChange = () => refreshHighlights();

const currentPid = () => queries.currentPlayerId(state);

// ------------------------------------------------------------ オンライン対戦(M5)の状態

/** オンライン対戦中の接続。null = この端末で遊ぶ(ホットシート) */
interface NetSession {
  client: OnlineClient;
  seats: SeatInfo[];
  host: number;
  /** 試合の画面に入っているか(待合室では false) */
  inGame: boolean;
  /** これから見せる手(CPU の手は間を置いて 1 手ずつ) */
  queue: { step: Step; delay: number }[];
  playing: boolean;
  /** 部屋に入れなかった理由(この後で接続が閉じる) */
  fatal: string | null;
}
let net: NetSession | null = null;

/** 画面の主語: オンラインなら自分の席、ホットシートなら手番の人 */
/**
 * この端末の人。オンラインは自分の席、ホットシートは「いま遊んでいる人」(CPU の手番中は直前の人)。
 * メニュー・資源バー・手札・選択は、いつもこの人のものだけを映す(他人の資源・手札・造船は見せない)。
 */
const me = () => (net && net.client.seat !== null ? net.client.seat : (fogViewer ?? currentPid()));

// ------------------------------------------------------------ ゲームの開始・進行

/** 進行中の CPU 手番を識別する番号。ゲームを開始し直すと進み、古い CPU の続きは捨てられる */
let aiRun = 0;

function startGame(
  players: SetupPlayer[],
  newSeed: number,
  opts: SetupOptions = { fog: QUICK_FOG },
  commanders: (string | undefined)[] = [],
  nations: (NationId | undefined)[] = [],
): void {
  seed = newSeed;
  aiRun++;
  dropRoulette();
  truth = GALLERY
    ? buildGalleryState()
    : createGame({
        seed,
        players: players.map((p, i) => ({
          name: p.name,
          kind: p.ai ? ("ai" as const) : ("human" as const),
          ...(commanders[i] ? { commander: commanders[i] } : {}),
          ...(nations[i] ? { nation: nations[i] } : {}),
        })),
        ...(opts.fog ? { fog: true } : {}),
      }).state;
  memories.clear();
  const humans = truth.players.filter((p) => p.kind === "human").map((p) => p.id);
  for (const pid of humans) memories.set(pid, new FogMemory(pid));
  const first = queries.currentPlayerId(truth);
  fogViewer = humans.includes(first) ? first : (humans[0] ?? null);
  state = shownFor(truth, fogViewer);
  observeFog(truth, truth, []);
  sel = null;
  pendingCard = null;
  deadline = null;
  log.clear();
  view.setState(state);
  if (COMPACT() && !GALLERY) view.zoom(PHONE_ZOOM);
  hud.setTimer(null);
  hoverEl.style.display = "none";
  renderAll();
  beginTurn();
}

/** 手番の開始: 母港へカメラを寄せ、(ホットシートなら)交代画面を出してから時計を動かす */
function showTurnBanner(pid: number): void {
  const p = state.players[pid];
  if (!p) return;
  const banner = el("cast");
  banner.className = "cast turn";
  banner.style.setProperty("--c", `#${PLAYER_COLORS[pid % 4]!.toString(16).padStart(6, "0")}`);
  banner.innerHTML = `<span class="ct"><span class="who"><span class="shape">${PLAYER_SHAPES[pid]}</span>手番</span><b>${pid === me() && !isAiTurn() ? "あなたの手番" : `${esc(p.name)} の手番`}</b></span>`;
  void banner.offsetWidth;
  banner.classList.add("show");
  clearTimeout(castTimer);
  castTimer = window.setTimeout(() => banner.classList.remove("show"), 1400);
}

function beginTurn(): void {
  const cur = queries.getPlayer(state, currentPid());
  if (state.status === "playing" && (net || cur.kind === "ai")) showTurnBanner(cur.id);
  if (!GALLERY) view.focusOn(cur.hq.pos);
  if (cur.kind === "ai") return runAi();
  if (fogViewer !== cur.id) {
    // 霧: 次の人の見え方に切り替える(霧ありの交代画面は不透明なので、前の人には見えない)
    fogViewer = cur.id;
    state = shownFor(truth, fogViewer);
    // 前の人の見え方で動いている艦は、終点へ飛ばす(次の人に見えない艦が動いて見えないように)
    if (state.config.fog) view.finishMoves();
    view.updateEntities(state, ghostsNow());
  }
  // 指揮官をまだ選んでいない人には、指揮官タブを開いておく
  if (!cur.commander && cur.commanderOffers.length > 0) {
    hud.openTab("commander");
    showSheet();
  }
  if (QUICK) return startClock();
  overlay.showHandoff(state, startClock);
}

const isAiTurn = () => state.status === "playing" && queries.getPlayer(state, currentPid()).kind === "ai";

/** いま操作できない理由(null = 操作できる) */
function lockReason(): string | null {
  if (net) {
    if (!net.inGame) return "試合前です";
    if (state.status !== "playing") return "試合は終わりました";
    if (net.queue.length > 0 || net.playing) return "相手の手を表示しています";
    if (currentPid() !== me()) return `${queries.getPlayer(state, currentPid()).name} の手番です`;
    return null;
  }
  return isAiTurn() ? "CPU の手番です" : null;
}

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
    let action = decide(truth, pid); // CPU も霧に従う(見えない艦は decide の中で除く)
    if (++steps > 60) action = { type: "EndTurn", player: pid, reason: "manual" }; // 暴走の保険
    const err = dispatch(action);
    if (err) {
      dispatch({ type: "EndTurn", player: pid, reason: "manual" });
      return;
    }
    if (run === aiRun && state.status === "playing" && currentPid() === pid) {
      // 攻撃などの演出があれば、終わってから次の手へ
      if (action.type !== "MoveShip") return void motion.then(() => setTimeout(step, AI_STEP_MS));
      // 移動: カメラは艦に付いていく(霧の中の艦は動かさないので寄せない)。動き終わってから次の手へ
      if (view.motionScale === 0 && state.ships[action.shipId]) view.focusOn(state.ships[action.shipId]!.pos);
      void motion.then(() => setTimeout(step, AI_AFTER_MOVE_MS));
    }
  };
  setTimeout(step, AI_STEP_MS);
}

/** 人の操作(クリック・ショップ)。CPU の手番中は受け付けない */
function userDispatch(action: Action): string | null {
  const why = lockReason();
  if (why) return why;
  if (action.type === "EndTurn" && roulette.open) roulette.close();
  if (net) return sendOnline(action);
  return dispatch(action);
}

function startClock(): void {
  deadline = performance.now() + state.config.turnTimeSec * 1000;
}

setInterval(() => {
  if (deadline === null || state.status === "finished") return;
  const left = (deadline - performance.now()) / 1000;
  // オンラインでは CPU の手を見せている分だけ締め切りが先にある。表示は持ち時間を超えないようにする
  hud.setTimer(Math.min(left, state.config.turnTimeSec));
  if (net) return; // 時間切れはサーバが判定する
  if (left <= 0) {
    deadline = null;
    hud.showMessage("時間切れ。手番を終了します", "error");
    dispatch({ type: "EndTurn", player: currentPid(), reason: "timeout" });
  }
}, 200);

/** 母港が撃たれたら、その港の柱を点滅させる */
function noteHqHits(events: readonly GameEvent[]): void {
  for (const e of events) if (e.type === "DamageDealt" && typeof e.to === "object") view.alertHq(e.to.hq);
}

/** 盤面(艦・鉱山・宝箱)が変わりうる行動か */
const CHANGES_BOARD = new Set<Action["type"]>(["MoveShip", "Attack", "Explore", "HQFire", "EndTurn", "UpgradeMine", "PlayCard", "AssignCommander", "CommanderSkill", "CaptureMine", "RefitShip"]);

/** 行動を core に渡す。失敗したら理由の文字列を返す */
function dispatch(action: Action): string | null {
  if (action.type === "EndTurn" && roulette.open) roulette.close(); // 手番の交代画面にルーレットを残さない
  const before = state;
  const beforeTruth = truth;
  const r = applyAction(truth, action);
  if (!r.ok) return r.error.message;
  truth = r.state;
  state = shownFor(truth, fogViewer);
  const shown = fogViewer === null ? r.events : eventsFor(beforeTruth, truth, r.events, fogViewer);
  const hotseatSeats = truth.players.filter((p) => p.kind === "human").length;
  // 人が 2 人以上いるホットシートでは、次の人にログから中身が読めないよう、中身はログに残さない
  const logEvents = hotseatSeats > 1 ? redactChest([...shown], null) : shown;
  const delayLog = action.type === "Explore" && maybeRoulette(shown, before, state, queries.getPlayer(beforeTruth, action.player).kind === "human" ? action.player : null, () => log.addEvents(logEvents, before, state));
  if (!delayLog) log.addEvents(logEvents, before, state);
  noteHqHits(shown);
  if (action.type === "Explore") noticeChest(shown, state, fogViewer);
  observeFog(beforeTruth, truth, r.events);
  if (CHANGES_BOARD.has(action.type)) {
    const moves = movesIn(shown);
    const follow = "player" in action && queries.getPlayer(beforeTruth, action.player).kind === "ai";
    const done = view.updateEntities(state, ghostsNow(), moves, { follow, effects: { events: shown, before } });
    // 移動・戦闘の演出が終わるまで、CPU は次の手を待つ
    if (moves.length > 0 || view.lastEffects.cues.length > 0) motion = done.then(afterMotion);
  }

  if (state.status === "finished") return finish(r.events);
  if (action.type === "EndTurn") {
    sel = null;
    closeCapture();
    pendingCard = null;
    hud.setPendingCard(null);
    beginTurn();
  } else if (sel?.kind === "ship" && !state.ships[sel.shipId]) sel = null; // 選択中の艦が沈んだ
  renderAll();
  return null;
}

// ------------------------------------------------------------ スマホ: ズーム・文字選択の抑止

// iOS の拡大(ピンチ)と、長押しのメニュー・文字選択を止める(ダブルタップの拡大は CSS の touch-action: manipulation で止める)。盤面のピンチ操作は GameView が自前で処理する
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault());
document.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
});
document.addEventListener("selectstart", (e) => {
  if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
});

// ------------------------------------------------------------ 戦場の霧(M6)

/** ホットシートで、pid に見せる盤面 */
function shownFor(s: GameState, pid: PlayerId | null): GameState {
  return pid === null ? s : withoutHiddenShips(s, pid);
}

/** ホットシート: 1 手ごとに、人それぞれの記憶を更新する(自分の番でない間に見えた敵艦も覚える) */
function observeFog(before: GameState, after: GameState, events: GameEvent[]): void {
  if (!after.config.fog) return;
  for (const [pid, mem] of memories) mem.observe(shownFor(after, pid), eventsFor(before, after, events, pid));
}

/** 霧の画面の主(オンラインは自分の席) */
const fogPid = (): PlayerId | null => (net ? net.client.seat : fogViewer);

/** いま出す影(霧なし・全部見える人には出さない) */
function ghostsNow() {
  const pid = fogPid();
  if (pid === null || !state?.config.fog || seesAll(state, pid)) return [];
  return memories.get(pid)?.ghosts(state) ?? [];
}

/** 見えないマスを暗く覆う */
function renderFog(): void {
  const pid = fogPid();
  if (pid === null || !state.config.fog || seesAll(state, pid)) return view.setFog([]);
  const seen = visibleTiles(state, pid);
  const n = state.map.size;
  const hidden: Coord[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!seen.has(y * n + x) && state.map.terrain[y * n + x] !== "void") hidden.push({ x, y });
  view.setFog(hidden);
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
  view.setViewer(me());
  renderFog();
  hud.viewer = me();
  hud.setLocked(lockReason());
  el("tb-end").toggleAttribute("disabled", lockReason() !== null);
  const left = lockReason() === null && state.status === "playing" ? idleShips(state, me()).length : 0;
  if (left > 0) el("tb-end").dataset.left = String(left);
  else delete el("tb-end").dataset.left;
  edgeList = state.status === "playing" ? edgeTargets(state, me()) : [];
  renderInfo();
  hud.render(hudState());
  refreshHighlights();
  renderUnit();
  renderCapture();
}

function renderInfo(): void {
  const cur = queries.getPlayer(state, currentPid());
  const { field, effects } = activeSummary(state);
  const cmdLine = commanderSummary(state, me());
  infoEl.innerHTML = `<h1>戦艦カードバトル</h1>
    ${net ? netInfo() : `<div class="row">マップ seed <b>${seed}</b>(${state.players.length} 人)</div>`}
    ${state.config.fog ? `<div class="row">${icon("ui:fog", { size: 22 })} 戦場の霧 <b>あり</b></div>` : ""}
    <div class="row">艦の動き <button id="motion-mode" class="kind" aria-label="艦の動きの速さを切り替える">${MOTION_LABEL[motionMode]}</button></div>
    <div class="row">効果音 <button id="sound-mode" class="kind" aria-label="効果音のオンとオフを切り替える">${sfx.enabled ? "オン" : "オフ"}</button></div>
    <div class="row">手番 <b>${PLAYER_SHAPES[cur.id]} ${cur.name}</b></div>
    ${state.players.some((p) => p.nation) ? `<div class="row nations">国 ${state.players.map((p) => (p.nation ? `<span class="nrow" style="--pc:#${PLAYER_COLORS[p.id]!.toString(16).padStart(6, "0")}"><span class="shape">${PLAYER_SHAPES[p.id]}</span>${icon(`nation:${p.nation}`, { size: 22 })}</span>` : "")).join("")}</div>` : ""}
    <div class="row">${state.field ? icon(`card:${state.field.defId}`, { size: 28 }) : "場"} <b>${field ? esc(field) : "なし"}</b></div>
    ${cmdLine ? `<div class="row">${icon(queries.getPlayer(state, me()).commander ? `cmd:${queries.getPlayer(state, me()).commander!.defId}` : "ui:commander", { size: 22 })} 指揮官 <b>${esc(cmdLine)}</b></div>` : ""}
    ${effects.length ? `<div class="row eff">効果 ${effects.map((e) => `<b>${esc(e)}</b>`).join(" ・ ")}</div>` : ""}`;
}

// 艦の動きの設定ボタン(情報パネルの中。パネルは作り直されるので、親で受ける)
infoEl.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("#sound-mode")) {
    toggleSound();
    renderInfo();
    return;
  }
  if (!(e.target as HTMLElement).closest("#motion-mode")) return;
  motionMode = nextMotion(motionMode);
  saveMotion(localStorage, motionMode);
  if (ANIM_OVERRIDE === null) view.motionScale = MOTION_SCALE[motionMode];
  // 動いている最中に「なし」にしたときは、その場で終点へ
  if (view.motionScale === 0) view.finishMoves();
  renderInfo();
});

// ------------------------------------------------------------ カードの使用

/** 手札のカードが押された。対象を取らないカードはすぐ出し、盤面で選ぶカードは選択待ちにする */
function pickCard(cardId: string): string | null {
  const why = lockReason();
  if (why) return why;
  const pid = me();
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
  if (sel?.kind === "ship" && !view.isMoving(sel.shipId)) {
    const ship = state.ships[sel.shipId];
    const direct = ship && playAction(state, pid, cardId, ship.pos);
    if (direct && p.def.target === "ownShip") return userDispatch(direct);
  }
  pendingCard = cardId;
  hud.setPendingCard(cardId);
  if (COMPACT()) setPanel(null); // 盤面が見えるように引き出しを閉じる
  refreshHighlights();
  hud.showMessage("紫のマスをタップして使います", "ok");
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
  const pid = me();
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
  // 相手の艦を調べているとき: 艦のマスと、その射程が届くマスだけを出す
  if (sel.kind === "ship") {
    const inspected = state.ships[sel.shipId];
    if (inspected && inspected.owner !== pid) {
      view.setHighlight("select", [inspected.pos]);
      view.setHighlight("threat", threatTiles(state, inspected));
      return;
    }
  }
  // 動いている艦の行き先・攻撃範囲は、止まってから出す(afterMotion)
  if (sel.kind === "ship" && view.isMoving(sel.shipId)) return;
  const pos = sel.kind === "ship" ? state.ships[sel.shipId]?.pos : sel.kind === "hq" ? queries.getPlayer(state, pid).hq.pos : sel.tile;
  if (pos) view.setHighlight("select", [pos]);
  const plan = planFor(state, pid, sel);
  const toCoords = (keys: Iterable<string>) => [...keys].map((k) => ({ x: Number(k.split(",")[0]), y: Number(k.split(",")[1]) }));
  view.setHighlight("move", [...plan.moves.values()].map((m) => m.pos));
  view.setHighlight("attack", toCoords(plan.attacks.keys()));
  view.setHighlight("explore", toCoords(plan.explores.keys()));
  view.setHighlight("capture", toCoords(plan.captures.keys()));
}

function renderUnit(): void {
  const pid = me();
  const preview = previewAt(state, pid, sel, hoverTile);
  let name: string | null = null;
  if (preview && hoverTile) {
    const t = planFor(state, pid, sel).attacks.get(key(hoverTile))?.target;
    if (t) name = t.kind === "ship" ? (getShipClass(t.ship.classId)?.name ?? null) : `${state.players[t.owner]!.name}の母港`;
  }
  renderUnitPanel(unitEl, state, pid, sel, preview, name, nickOf);
  const s = sel?.kind === "ship" ? state.ships[sel.shipId] : undefined;
  hud.setSelectedShip(s && s.owner === pid ? s.id : null);
}

/** 自分の艦の名前(持ち主だけが見る。端末に保存。M15) */
function nickOf(shipId: string): string | null {
  const s = state.ships[shipId];
  if (!s || s.owner !== me()) return null;
  return shipNameOf(localStorage, gameKey(state.config.seed, s.owner), shipId);
}

unitEl.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  const ship = b?.dataset.ship ? state.ships[b.dataset.ship] : undefined;
  if (!b || !ship || ship.owner !== me()) return;
  e.stopPropagation();
  if (b.dataset.act === "rename") {
    const now = nickOf(ship.id) ?? "";
    const typed = window.prompt(`${getShipClass(ship.classId)?.name ?? "艦"}の名前(12 文字まで。空にすると消える)`, now);
    if (typed === null) return;
    setShipName(localStorage, gameKey(state.config.seed, ship.owner), ship.id, cleanName(typed));
    renderUnit();
  } else if (b.dataset.act === "open-refit") {
    hud.setSelectedShip(ship.id);
    hud.openTab("build");
    if (TOUCH) setPanel("sheet");
  }
});

// ------------------------------------------------------------ マスの情報(ホバー)

const TERRAIN_NAMES = { sea: "海", shoal: "浅瀬", island: "島", hq: "母港", void: "盤外" } as const;
const KIND_NAMES = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" } as const;

function describeTile(t: Coord): string {
  const lines = [`(${t.x}, ${t.y}) ${TERRAIN_NAMES[state.map.terrain[t.y * state.map.size + t.x]!]}`];
  const owner = (id: number | null) => (id === null ? "中立" : `${PLAYER_SHAPES[id]} ${state.players[id]!.name}`);
  const mine = queries.mineAt(state, t);
  const ic = (id: string) => icon(id, { size: 16, tip: false });
  if (mine) lines.push(`${ic(`map:mine-${mine.kind}`)} ${KIND_NAMES[mine.kind]} Lv${mine.level}・${owner(mine.owner)}${mine.capture ? `(${owner(mine.capture.by)}が占領中)` : ""}`);
  const chest = Object.values(state.chests).find((c) => c.pos.x === t.x && c.pos.y === t.y);
  if (chest) lines.push(`${ic("map:chest")} 宝箱 T${chest.tier}${chest.opened ? "(開封済み)" : ""}`);
  const ship = queries.shipAt(state, t);
  if (ship) lines.push(`${ic(`ship:${ship.classId}`)} ${getShipClass(ship.classId)?.name} ${ic("stat:hp")}${ship.hp}・${owner(ship.owner)}`);
  const trap = Object.values(state.traps).find((tr) => tr.owner === me() && tr.pos.x === t.x && tr.pos.y === t.y);
  if (trap) lines.push(`${ic("map:trap")} 自分の機雷(${trap.damage} ダメージ)`);
  const ghost = !ship && ghostsNow().find((g) => g.pos.x === t.x && g.pos.y === t.y);
  if (ghost) lines.push(`${ic(`ship:${ghost.classId}`)} 見失った ${getShipClass(ghost.classId)?.name}・${owner(ghost.owner)}(${ghost.age === 0 ? "さっき" : `${ghost.age} 手番前`}に見た位置)`);
  const pid = fogPid();
  if (pid !== null && state.config.fog && !seesAll(state, pid) && !visibleTiles(state, pid).has(t.y * state.map.size + t.x)) lines.push(`${ic("ui:fog")} 霧で見えない`);
  const hq = state.players.find((p) => p.hq.pos.x === t.x && p.hq.pos.y === t.y);
  if (hq) lines.push(`${ic("map:hq")} 母港 ${ic("stat:hp")}${hq.hq.hp}・${owner(hq.id)}`);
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
  if (net ? !net.inGame : isAiTurn()) return;
  const pid = me();
  const there = t ? queries.shipAt(state, t) : undefined;
  if (there && view.isMoving(there.id)) return hud.showMessage("動いている艦は、止まるまで選べません");
  if (pendingCard) {
    const action = t ? playAction(state, pid, pendingCard, t) : null;
    if (!action) return hud.showMessage("そのマスには使えません(紫のマスを選んでください)");
    const err = userDispatch(action);
    if (err) hud.showMessage(err);
    else cancelCard();
    return;
  }
  const wasOpen = capture;
  closeCapture();
  const r = resolveClick(state, pid, sel, t);
  if (r.action && sel?.kind === "ship" && view.isMoving(sel.shipId)) return hud.showMessage("移動が終わるまで待ってください");
  if (r.action && TOUCH && t && (r.action.type === "Attack" || r.action.type === "HQFire")) {
    // 指では予告ダメージを見てから撃てないので、1 回目は予告を出すだけ、同じマスをもう一度タップで撃つ
    const k = key(t);
    if (armedAttack !== k) {
      armedAttack = k;
      renderUnit();
      return hud.showMessage("もう一度タップで攻撃します", "ok");
    }
  }
  armedAttack = null;
  if (r.action) {
    const err = userDispatch(r.action);
    if (err) hud.showMessage(err);
    return;
  }
  // 鉱山をタップ: 隣に行動できる自艦がいれば、占領のポップアップを出す(同じ鉱山をもう一度タップで閉じる)
  const offer = captureOffer(state, pid, t);
  if (offer && wasOpen?.mineId !== offer.mine.id) {
    const keepShip = sel?.kind === "ship" ? sel.shipId : undefined;
    openCapture(offer.mine.id, keepShip);
  } else if (t && !offer && wasOpen === null) {
    const m = queries.mineAt(state, t);
    if (m && m.owner !== pid && m.capture === null) hud.showMessage("艦を鉱山の隣へ動かすと、占領できます", "ok");
  }
  sel = r.selection;
  const mine = sel?.kind === "tile" ? queries.mineAt(state, sel.tile) : undefined;
  hud.setSelectedMine(mine ? mine.id : null);
  refreshHighlights();
  renderUnit();
});

/** 選択・カードの取消(Esc キーと、画面の「選択解除」ボタン) */
function clearSelection(): void {
  cancelCard();
  closeCapture();
  sel = null;
  armedAttack = null;
  hud.setSelectedMine(null);
  refreshHighlights();
  renderUnit();
}

// ------------------------------------------------------------ 鉱山の占領ポップアップ

/** 開いているポップアップ(鉱山と、占領に使う艦) */
let capture: { mineId: string; shipId: string } | null = null;

function openCapture(mineId: string, preferShip?: string): void {
  const mine = state.mines[mineId];
  const offer = mine ? captureOffer(state, me(), mine.pos) : null;
  if (!offer) return;
  capture = { mineId, shipId: offer.ships.some((s) => s.id === preferShip) ? preferShip! : offer.ships[0]!.id };
  renderCapture();
}

function closeCapture(): void {
  capture = null;
  captureEl.style.display = "none";
}

/** 盤面が変わったとき: 占領できなくなっていれば閉じ、艦の選択・表示を合わせる */
function renderCapture(): void {
  if (!capture) return;
  const mine = state.mines[capture.mineId];
  const offer = mine && lockReason() === null && !isAiTurn() ? captureOffer(state, me(), mine.pos) : null;
  if (!offer) return closeCapture();
  if (!offer.ships.some((s) => s.id === capture!.shipId)) capture.shipId = offer.ships[0]!.id;
  captureEl.innerHTML = captureHtml(state, offer, capture.shipId);
  captureEl.style.display = "";
  placeCapture();
}

/** ポップアップを鉱山のマスの近くに置く(カメラが動いても追う) */
function placeCapture(): void {
  if (!capture) return;
  const mine = state.mines[capture.mineId];
  const s = mine ? view.tileToScreen(mine.pos) : null;
  if (!s) {
    captureEl.style.visibility = "hidden";
    return;
  }
  const bottomInset = COMPACT() ? 64 : 8;
  const at = placePopup(s, { w: captureEl.offsetWidth, h: captureEl.offsetHeight }, { w: window.innerWidth, h: window.innerHeight, bottomInset });
  captureEl.style.left = `${Math.round(at.left)}px`;
  captureEl.style.top = `${Math.round(at.top)}px`;
  captureEl.style.visibility = "visible";
}

// ------------------------------------------------------------ 画面の外の自分の港・艦への矢印

const edgeEl = el("edge");
/** いまの盤面での目印の対象(renderAll で更新) */
let edgeList: EdgeTarget[] = [];
const edgeButtons = new Map<string, HTMLButtonElement>();
const EDGE_MAX_SHIPS = 3;

function placeEdges(): void {
  const hide = state.status !== "playing" || document.getElementById("overlay")?.classList.contains("show");
  const w = window.innerWidth, h = window.innerHeight;
  const top = COMPACT() ? el("bar").getBoundingClientRect().bottom + 4 : 56;
  const bottom = COMPACT() ? h - el("touchbar").getBoundingClientRect().top + 4 : 8;
  const found: { t: EdgeTarget; x: number; y: number; angle: number; d: number }[] = [];
  if (!hide) {
    for (const t of edgeList) {
      const p = view.tileToScreen(t.pos);
      if (!p) continue;
      const e = placeOnEdge(p, { w, h, top, bottom }, 26);
      if (e) found.push({ t, ...e, d: Math.hypot(p.x - w / 2, p.y - h / 2) });
    }
  }
  // 母港 + 画面の中心に近い順に艦を数隻
  const shown = [...found.filter((f) => f.t.isHq), ...found.filter((f) => !f.t.isHq).sort((a, b) => a.d - b.d).slice(0, EDGE_MAX_SHIPS)];
  // 重なった矢印は、縁に沿って横へずらす
  const placed: { x: number; y: number }[] = [];
  for (const f of shown) {
    const tx = -Math.sin(f.angle), ty = Math.cos(f.angle);
    for (let k = 0; k < 8 && placed.some((q) => Math.hypot(q.x - f.x, q.y - f.y) < 44); k++) {
      const step = 44 * (Math.floor(k / 2) + 1) * (k % 2 === 0 ? 1 : -1);
      const x = Math.min(w - 26, Math.max(26, f.x + tx * step)), y = Math.min(h - bottom - 26, Math.max(top + 26, f.y + ty * step));
      if (!placed.some((q) => Math.hypot(q.x - x, q.y - y) < 44)) {
        f.x = x;
        f.y = y;
        break;
      }
    }
    placed.push({ x: f.x, y: f.y });
  }
  const ids = new Set(shown.map((f) => f.t.id));
  for (const [id, b] of edgeButtons) if (!ids.has(id)) { b.remove(); edgeButtons.delete(id); }
  const pc = "#" + PLAYER_COLORS[me()]!.toString(16).padStart(6, "0");
  for (const f of shown) {
    let b = edgeButtons.get(f.t.id);
    if (!b) {
      b = document.createElement("button");
      b.innerHTML = `${icon(f.t.icon, { size: 24, tip: false })}<i></i>`;
      b.setAttribute("aria-label", f.t.isHq ? "自分の母港へ" : "自分の艦へ");
      b.dataset.pos = "";
      const id = f.t.id;
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const t = edgeList.find((x) => x.id === id);
        if (t) view.focusOn(t.pos);
      });
      edgeEl.appendChild(b);
      edgeButtons.set(f.t.id, b);
    }
    b.style.setProperty("--pc", pc);
    b.style.left = `${Math.round(f.x)}px`;
    b.style.top = `${Math.round(f.y)}px`;
    (b.querySelector("i") as HTMLElement).style.transform = `rotate(${f.angle + Math.PI / 2}rad) translateY(-27px)`;
  }
}
view.onFrame(() => {
  placeCapture();
  placeEdges();
});

captureEl.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!b || !capture) return;
  if (b.dataset.act === "cp-close") return clearSelection();
  if (b.dataset.act === "cp-pick") {
    capture.shipId = b.dataset.ship!;
    sel = { kind: "ship", shipId: capture.shipId };
    refreshHighlights();
    renderUnit();
    return renderCapture();
  }
  if (b.dataset.act === "cp-go") {
    const err = userDispatch({ type: "CaptureMine", player: me(), shipId: b.dataset.ship!, mineId: b.dataset.mine! });
    if (err) return hud.showMessage(err);
    closeCapture();
    sel = null;
    hud.setSelectedMine(null);
    refreshHighlights();
    renderUnit();
  }
});

// ------------------------------------------------------------ 狭い画面(スマホ)の操作

type Panel = "sheet" | "info" | null;
let openPanel: Panel = null;
/** 下の引き出し(造船・市場・手札・指揮官)と、上の情報パネルを、どちらか 1 つだけ開く */
function setPanel(p: Panel): void {
  openPanel = p;
  document.body.classList.toggle("sheet-open", p === "sheet");
  document.body.classList.toggle("info-open", p === "info");
  for (const b of Array.from(document.querySelectorAll<HTMLElement>("#touchbar [data-panel]"))) b.classList.toggle("on", b.dataset.panel === p);
}
for (const b of Array.from(document.querySelectorAll<HTMLElement>("#touchbar [data-panel]"))) b.addEventListener("click", () => setPanel(openPanel === b.dataset.panel ? null : (b.dataset.panel as Panel)));
el("tb-rot-l").addEventListener("click", () => view.rotate(-1));
el("tb-rot-r").addEventListener("click", () => view.rotate(1));
el("tb-clear").addEventListener("click", clearSelection);
el("tb-end").addEventListener("click", () => (document.querySelector("#bar .end") as HTMLButtonElement | null)?.click());
compactQuery.addEventListener("change", () => setPanel(null));
/** 狭い画面で、メニューを開く(指揮官の選択の促しなど) */
const showSheet = () => COMPACT() && setPanel("sheet");

/** 2 回タップの攻撃: 1 回目に押したマス(予告ダメージを出している) */
let armedAttack: string | null = null;

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.code === "Escape") clearSelection();
  else if (e.code === "KeyN" && QUICK && !net) {
    seed += 1;
    history.replaceState(null, "", `?seed=${seed}`);
    startGame(defaultPlayers(), seed);
  }
});

/**
 * 試合前の準備(M11・M13): 全員が国を選び、次に人ごとにランダムな 3 人の指揮官から 1 人を選ぶ。CPU は自動。
 * 人が 2 人以上いるときは、選ぶものを他の人に見せないよう、1 人ずつ画面を渡す。選び終えたら試合を始める。
 */
function startPrematch(players: SetupPlayer[], newSeed: number, opts: SetupOptions): void {
  const offers = prematchOffers(newSeed, players.length);
  const picks: (string | undefined)[] = [];
  const nations: (NationId | undefined)[] = [];
  const humans = players.filter((p) => !p.ai).length;
  const cover = (i: number, step: string, show: () => void) => {
    if (humans > 1) overlay.showPrepCover({ name: players[i]!.name, seat: i, step }, show);
    else show();
  };
  const nextCommander = (i: number): void => {
    if (i >= players.length) {
      overlay.hide();
      return startGame(players, newSeed, opts, picks, nations);
    }
    const p = players[i]!;
    if (p.ai) {
      picks[i] = pickPrematchCommander(offers[i]!, POLICY);
      return nextCommander(i + 1);
    }
    cover(i, "指揮官", () =>
      overlay.showPrepPick({ who: { name: p.name, seat: i }, offers: offers[i]!, mine: null }, (defId) => {
        picks[i] = defId;
        nextCommander(i + 1);
      }),
    );
  };
  const nextNation = (i: number): void => {
    if (i >= players.length) return nextCommander(0);
    const p = players[i]!;
    if (p.ai) {
      nations[i] = pickPrematchNation(Math.random);
      return nextNation(i + 1);
    }
    cover(i, "国", () =>
      overlay.showNationPick({ who: { name: p.name, seat: i }, offers: [...NATION_IDS], mine: null }, (n) => {
        nations[i] = (n as NationId | null) ?? randomNation(Math.random);
        nextNation(i + 1);
      }),
    );
  };
  nextNation(0);
}

function startSetup(): void {
  deadline = null;
  hud.setTimer(null);
  overlay.showSetup(
    seed,
    (players, s, opts) => startPrematch(players, s, opts),
    () => openOnlineEntry(),
  );
}

// ------------------------------------------------------------ オンライン対戦(M5)

/** 行動をサーバへ送る。手元の見え方で検証できるものは先に検証して、理由をすぐ返す */
function sendOnline(action: Action): string | null {
  if (action.type !== "EndTurn") {
    try {
      const r = applyAction(state, action);
      if (!r.ok) return r.error.message;
    } catch {
      // 伏せた情報(山札など)のせいで手元では検証できない。サーバに任せる
    }
  }
  net!.client.act(action);
  return null;
}

/** 入口(名前・部屋を作る・部屋コードで入る) */
function openOnlineEntry(error?: string): void {
  leaveOnline();
  deadline = null;
  hud.setTimer(null);
  overlay.showOnlineEntry(
    { name: localStorage.getItem(NAME_KEY) ?? "", code: params.get("room") ?? "", ...(error ? { error } : {}) },
    {
      onCreate: async (name) => {
        overlay.showWait("部屋を作っています…");
        try {
          connectOnline(await newRoomCode(), name, true);
        } catch (e) {
          openOnlineEntry(`サーバにつながりません(${e instanceof Error ? e.message : e})`);
        }
      },
      onJoin: (name, code) => (isRoomCode(code) ? connectOnline(code, name, false) : openOnlineEntry("部屋コードは 5 文字です(英大文字と数字)")),
      onBack: () => {
        setRoomInUrl(null);
        startSetup();
      },
    },
  );
}

function setRoomInUrl(code: string | null): void {
  const q = new URLSearchParams(location.search);
  if (code) q.set("room", code);
  else q.delete("room");
  const s = q.toString();
  history.replaceState(null, "", `${location.pathname}${s ? `?${s.replace(/=(&|$)/g, "$1")}` : ""}`);
}

function connectOnline(code: string, name: string, create: boolean): void {
  leaveOnline();
  if (name) localStorage.setItem(NAME_KEY, name);
  aiRun++; // 背景のホットシートの CPU を止める
  deadline = null;
  hud.setTimer(null);
  overlay.showWait(create ? "部屋を作っています…" : "部屋に入っています…");
  const session: NetSession = {
    client: null as unknown as OnlineClient,
    seats: [],
    host: -1,
    inGame: false,
    queue: [],
    playing: false,
    fatal: null,
  };
  net = session;
  session.client = new OnlineClient(code, name || "名無し", create, {
    onMessage: (m) => net === session && onNet(m),
    onStatus: (st, detail) => {
      if (net !== session) return;
      if (st === "reconnecting") hud.showMessage("接続が切れました。つなぎ直しています…");
      else if (st === "open" && session.inGame) hud.showMessage("つながりました", "ok");
      else if (st === "closed") openOnlineEntry(session.fatal ?? detail ?? "接続が切れました");
    },
  });
}

/** 部屋を出て、ホットシートに戻れる状態にする */
function leaveOnline(): void {
  if (!net) return;
  const s = net;
  net = null;
  s.client.leave();
  hud.viewer = null;
  hud.setLocked(null);
}

function onNet(m: ServerMsg): void {
  const s = net!;
  switch (m.t) {
    case "welcome":
      setRoomInUrl(m.code);
      return;
    case "lobby":
      s.seats = m.seats;
      s.host = m.host;
      s.inGame = false;
      s.queue = [];
      deadline = null;
      hud.setTimer(null);
      overlay.showLobby(
        { code: s.client.code, seats: m.seats, you: m.you, host: m.host, link: `${location.origin}${location.pathname}?room=${s.client.code}` },
        { onCpu: (add) => s.client.send({ t: "cpu", add }), onStart: (sd, opts) => s.client.send({ t: "start", ...(sd ? { seed: sd } : {}), ...(opts.fog ? { fog: true } : {}) }), onLeave: () => openOnlineEntry() },
      );
      return;
    case "prep":
      s.seats = m.seats;
      s.host = m.host;
      s.inGame = false;
      s.queue = [];
      deadline = null;
      hud.setTimer(null);
      {
        const v = {
          who: { name: m.seats[m.you]?.name ?? "", seat: m.you },
          offers: m.offers,
          mine: m.mine,
          roster: m.seats.map((p, i) => ({ name: p.name, seat: i, cpu: p.kind === "cpu", done: m.done[i] === true })),
          leftMs: m.leftMs,
        };
        if (m.stage === "nation") overlay.showNationPick(v, (n) => s.client.send({ t: "pick", nation: n ?? randomNation(Math.random, m.offers as NationId[]) }));
        else overlay.showPrepPick(v, (defId) => s.client.send({ t: "pick", commander: defId }));
      }
      return;
    case "sync":
      return enterOnlineGame(m);
    case "steps":
      if (m.turnLeftMs !== null) deadline = performance.now() + m.turnLeftMs;
      for (const step of m.steps) s.queue.push({ step, delay: m.ai ? NET_STEP_MS : 0 });
      return pump();
    case "presence": {
      m.seats.forEach((p, i) => {
        const was = s.seats[i];
        if (was && was.online && !p.online) hud.showMessage(`${p.name} の接続が切れました(20 秒たつと CPU が代わりに打ちます)`);
        if (was && !was.online && p.online) hud.showMessage(`${p.name} が戻りました`, "ok");
        if (was && !was.afk && p.afk) hud.showMessage(i === s.client.seat ? "時間切れが 3 回続いたので、CPU が代わりに打ちます。画面をクリックすると自分の操作に戻ります" : `${p.name} は時間切れが続いたので、CPU が代わりに打ちます`);
      });
      s.seats = m.seats;
      renderInfo();
      return;
    }
    case "error":
      if (m.fatal) s.fatal = m.message;
      else hud.showMessage(m.message);
      return;
  }
}

function enterOnlineGame(m: Extract<ServerMsg, { t: "sync" }>): void {
  const s = net!;
  const fresh = !s.inGame;
  s.inGame = true;
  s.seats = m.seats;
  s.host = m.host;
  s.queue = [];
  s.playing = false;
  aiRun++;
  dropRoulette();
  state = m.state;
  truth = m.state;
  if (fresh || !memories.has(m.you)) {
    memories.clear();
    memories.set(m.you, new FogMemory(m.you));
  }
  memories.get(m.you)!.observe(state, []);
  sel = null;
  pendingCard = null;
  hud.setPendingCard(null);
  hud.viewer = m.you;
  if (fresh) log.clear();
  view.setState(state, ghostsNow());
  if (COMPACT() && fresh) view.zoom(PHONE_ZOOM);
  overlay.hide();
  hoverEl.style.display = "none";
  deadline = m.turnLeftMs === null ? null : performance.now() + m.turnLeftMs;
  renderAll();
  if (state.status === "finished") return finishOnline(null);
  if (fresh) view.focusOn(queries.getPlayer(state, me()).hq.pos);
  onlineTurnStarted();
}

/** 届いた手を 1 つずつ見せる(CPU の手は NET_STEP_MS ずつ間を置く) */
function pump(): void {
  const s = net;
  if (!s || s.playing) return;
  const next = s.queue.shift();
  if (!next) return renderAll();
  s.playing = true;
  setTimeout(() => {
    if (net !== s) return;
    // 相手の艦の移動は、動き終わるまで次の手を出さない(溜まっていたら速めて追いつく)。自分の艦の移動は待たない(その間も操作できる)
    const others = applyStep(next.step, s.queue.length >= NET_CATCHUP_QUEUE ? NET_CATCHUP_SPEED : 1);
    void others.then(() => {
      if (net !== s) return;
      s.playing = false;
      pump();
    });
  }, next.delay);
}

/** 手を盤面に反映する。戻り値: 相手の艦の移動のアニメーションが終わったら解決する */
function applyStep(step: Step, speed = 1): Promise<void> {
  const before = state;
  state = { ...step.state, map: before.map } as GameState;
  truth = state;
  if (roulette.open && step.events.some((e) => e.type === "TurnStarted")) roulette.close();
  const delayLog = maybeRoulette(step.events, before, state, net?.client.seat ?? null, () => log.addEvents(step.events, before, state));
  if (!delayLog) log.addEvents(step.events, before, state);
  noteHqHits(step.events);
  noticeChest(step.events, state, net?.client.seat ?? null);
  if (net?.client.seat != null) memories.get(net.client.seat)?.observe(state, step.events);
  const mine = (id: string) => (state.ships[id] ?? before.ships[id])?.owner === me();
  const moves = movesIn(step.events);
  const theirs = moves.filter((m) => !mine(m.shipId));
  const done = view.updateEntities(state, ghostsNow(), moves, { speed, follow: theirs.length > 0, effects: { events: step.events, before } });
  const fx = view.lastEffects.cues.length > 0;
  if (moves.length > 0 || fx) void done.then(afterMotion);
  // 相手の手の戦闘の演出も、終わるまで次の手を出さない(自分の手は待たない: その間も操作できる)
  const theirTurn = queries.currentPlayerId(before) !== me();
  // カメラは、相手の艦の移動なら艦に付いていく(アニメーションなしのときだけ行き先へ寄せる)
  if (step.focus && (theirs.length === 0 || view.motionScale === 0)) view.focusOn(step.focus);
  if (state.status === "finished") {
    finishOnline(step.events);
    return Promise.resolve();
  }
  if (step.events.some((e) => e.type === "TurnStarted")) {
    sel = null;
    pendingCard = null;
    hud.setPendingCard(null);
    onlineTurnStarted();
  } else if (sel?.kind === "ship" && !state.ships[sel.shipId]) sel = null;
  renderAll();
  return theirs.length > 0 || (fx && theirTurn) ? done : Promise.resolve();
}

/** 自分の手番が来たら知らせる */
function onlineTurnStarted(): void {
  const cur = queries.getPlayer(state, currentPid());
  if (cur.id !== me() || net!.queue.length > 0) return;
  view.focusOn(cur.hq.pos);
  if (!cur.commander && cur.commanderOffers.length > 0) {
    hud.openTab("commander");
    showSheet();
  }
  hud.showMessage("あなたの手番です", "ok");
}

function finishOnline(events: GameEvent[] | null): void {
  const s = net!;
  deadline = null;
  hud.setTimer(null);
  sel = null;
  renderAll();
  const over = events?.find((e) => e.type === "GameOver");
  const reason = over && over.type === "GameOver" ? over.reason : state.round > state.config.roundLimit ? "roundLimit" : null;
  if (s.client.seat === s.host) overlay.showResult(state, reason, () => s.client.send({ t: "rematch" }), "同じ部屋でもう一度");
  else overlay.showResult(state, reason, () => openOnlineEntry(), "部屋を出る", "部屋主が「同じ部屋でもう一度」を押すと待合室に戻ります");
}

/** 情報パネルの、オンラインの行(部屋コード・自分・切断中の人) */
function netInfo(): string {
  const s = net!;
  const you = s.client.seat;
  const off = s.seats.filter((p) => !p.online).map((p) => esc(p.name));
  const afk = s.seats.filter((p) => p.online && p.afk).map((p) => esc(p.name));
  return `<div class="row net">部屋 <b>${esc(s.client.code)}</b> <small>あなた ${you === null ? "" : `${PLAYER_SHAPES[you]} ${esc(s.seats[you]?.name ?? "")}`}</small>${off.length ? ` <span class="off">${icon("st:offline", { size: 16 })}切断中: ${off.join("・")}</span>` : ""}${afk.length ? ` <span class="off">${icon("st:cpu", { size: 16 })}CPU が代打: ${afk.join("・")}</span>` : ""}</div>`;
}

/** 時間切れが続いて CPU に代わってもらっている人が、画面を触ったら自分の操作に戻す */
function backFromAfk(): void {
  const s = net;
  if (!s || s.client.seat === null || !s.seats[s.client.seat]?.afk) return;
  s.seats[s.client.seat] = { ...s.seats[s.client.seat]!, afk: false }; // 返事を待たずに何度も送らないように
  s.client.send({ t: "back" });
  hud.showMessage("自分の操作に戻りました", "ok");
}
window.addEventListener("pointerdown", backFromAfk);
window.addEventListener("keydown", backFromAfk);

// 背景に仮のマップを出しておく
startGame(defaultPlayers(), seed);
if (params.has("room")) {
  // 共有リンク(?room=コード)から来た。前に入った部屋なら、そのまま同じ席に戻る
  const code = (params.get("room") ?? "").toUpperCase();
  const name = localStorage.getItem(NAME_KEY);
  if (isRoomCode(code) && name && localStorage.getItem(`kantai.token.${code}`)) connectOnline(code, name, false);
  else openOnlineEntry();
} else if (!QUICK) startSetup();

// URL に ?debug を付けたときだけ、検証用にビューを公開する(ブラウザでの自動検証が使う)
if (params.has("debug")) {
  (window as unknown as { __kantai: unknown }).__kantai = { view, hud, get state() { return state; }, get truth() { return truth; }, dispatch, get net() { return net; }, applyStep, get ghosts() { return ghostsNow(); }, get motion() { return motion; } };
}
