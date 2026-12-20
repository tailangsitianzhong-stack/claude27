export * from "./types";
export * from "./actions";
export * from "./events";
export { RULES_VERSION } from "./version";
export { prematchOffers, randomOffer, randomNation } from "./prematch";
export { RULES, goldEquivalent } from "./data/rules";
export { SHIP_CLASSES, NAMED_SHIP_IDS, GENERIC_SHIPS, SHIP_SLOTS, getShipClass, isNamedShip } from "./data/ships";
export type { ShipClassDef, ShipHistory, Rarity, TraitId, HullType, NationId, ShipSlot } from "./data/ships";
export { NATION_DEFS, NATION_IDS, getNationDef, nationShips } from "./data/nations";
export type { NationDef } from "./data/nations";
export {
  MAP_SIZE,
  HEX_SIDE,
  SEAT_QUADRANTS,
  HEX_SEATS,
  idx,
  inBounds,
  onBoard,
  manhattan,
  hexDistance,
  distance,
  isAdjacent,
  sameLine,
  gridOf,
  neighbors,
  neighborsOf,
  neighbors4,
  neighbors4Of,
  rotate90,
  rotate120,
  seatSymmetry,
  toQuadrant,
  fromQuadrant,
  toSeat,
  fromSeat,
  sameCoord,
} from "./geometry";
export { generateMap, MapGenError, MAP_PARAMS, HEX_PARAMS, inHexSector0 } from "./map/generate";
export type { MapGenerator, MapGenInput, MapGenOutput } from "./map/types";
export { createGame, ConfigError } from "./setup";
export { applyAction } from "./engine";
export type { ApplyResult } from "./engine";
export type { ErrorCode } from "./context";
export { incomeOf, isUnderdog } from "./turn";
export { buildCost, marketPrice } from "./handlers/economy";
export { listBuildOptions, marketLimits } from "./shop";
export type { BuildOption } from "./shop";
export * as queries from "./queries";
export { viewFor, HIDDEN, eventVisibleTo, eventsFor, redactChest } from "./view";
export { SHIP_VISION, HQ_VISION, MINE_VISION, fogOn, seesAll, shipVision, visibleTiles, shipVisibleTo, visibleShipAt, visionSources, withoutHiddenShips } from "./fog";
export { replay, Recorder, ReplayError } from "./replay";
export type { GameRecord } from "./replay";
export { rollChest, chestProbabilities } from "./chest";
export type { ChestOutcome, ChestTier } from "./chest";
export { CHEST_DROP, CHEST_RESOURCE, CHEST_TIER_MULTIPLIER, PITY } from "./data/chests";
export { CARD_DEFS, TACTICAL_CARDS, getCardDef, FIELD_OWNER_TURNS, TRAP_PLACE_RANGE } from "./data/cards";
export { cardTargets, cardPlayability, checkCardTarget } from "./cards";
export { COMMANDER_DEFS, getCommanderDef } from "./data/commanders";
export {
  activeCommander,
  assignProblem,
  auraRadius,
  commanderLevel,
  flagshipOf,
  inCommanderAura,
  skillCooldown,
  skillMineTargets,
  skillProblem,
} from "./commander";
export type * from "./effects/dsl";
export { effectDefId } from "./effects/dsl";
export { compileMods } from "./effects/compile";
export { computeAttack, checkAttackLegal, attackableTargets, baseDamage } from "./combat/compute";
export type { AttackPreview } from "./combat/compute";
export { shipUnit, hqUnit } from "./combat/units";
export { reachableTiles, validateMovePath, tileCost, remainingMove } from "./movement";
export type { Reachable } from "./movement";
export { TRAIT_PARAMS } from "./data/traits";
export type { Unit } from "./traits/types";
export { powerTable, shipPower, expectedDamage, TRAIT_ODDS } from "./balance/power";
export type { ShipPower } from "./balance/power";
export { effectiveStats, sourcesFor, playerSources, fieldSource } from "./traits/sources";
export { getLegalActions } from "./legal";
export { MEDALS, VETERAN_ROUNDS, medalRank, medalMods, shipKills, isVeteran } from "./data/medals";
export type { MedalDef } from "./data/medals";
export { REFITS, REFIT_IDS, GENERAL_REFIT_IDS, REFITTED_FLAG, REFIT_HULL_FACTOR, getRefitDef, refitCost, refitsFor, shipRefit } from "./data/refits";
export type { RefitDef, RefitId } from "./data/refits";
export { refitProblem } from "./refit";
