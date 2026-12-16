/**
 * まだ絵がない ID(段階ごとに減らす。docs/m5-2-icons-plan.md §5)。P4 で全部描き終えたので空。
 * 描いたら DRAWN(drawn.ts など)に足して、ここから外す。データ(艦・カードなど)が増えて、
 * ここにも DRAWN にも無い ID ができると、テストが落ちる(描き忘れの検出)。
 */
export const PENDING: ReadonlySet<string> = new Set<string>([]);
