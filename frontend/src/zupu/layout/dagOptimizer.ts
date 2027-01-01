import type { Person } from '../types';

export interface OptimizeUnit {
  id: string;
  personId: string;
  spouseIds: string[];
}

export interface OptimizeDagParams {
  units: Map<string, OptimizeUnit>;
  positions: Map<string, { x: number; y: number }>;
  persons: Record<string, Person>;
  personToUnit: Map<string, string>;
  unitWidth: (unit: OptimizeUnit) => number;
  cardWidth: number;
  coupleGap: number;
  nodesep: number;
  orderFn: (unit: OptimizeUnit) => string[];
}

interface OptEdge {
  au: string;
  aCard: string | null;
  childPid: string;
  bu: string;
}

interface SibLink {
  a: string;
  b: string;
  w: number;
}

const SIBLING_WEIGHT = 1;
const CROSSING_WEIGHT = 2000;

/**
 * 图谱（DAG）布局的综合优化：
 * 目标函数 = 亲子连线总长度 + 同胞距离 + 交叉数 × 惩罚系数。
 * 允许两类交换：
 *   1) 同一代内的家庭单元互换（兄妹/各支次序）；
 *   2) 家庭单元内部互换（夫妻谁在上/下或左/右）。
 * 交叉按「合并后的连线」计算：同一父母单元的双亲对同一子女只算一条，
 * 从夫妻单元中线引出（渲染时 dagEdges 也按同样规则只画一条）。
 *
 * 会直接改写 positions 里各单元的交叉轴坐标，并返回优化后的单元内卡片顺序。
 */
export function optimizeDagCards(params: OptimizeDagParams): Map<string, string[]> | null {
  const { units, positions, persons, personToUnit, unitWidth, cardWidth, coupleGap, nodesep, orderFn } =
    params;
  const laidOut = [...positions.keys()];
  if (laidOut.length === 0) return null;
  const laidSet = new Set(laidOut);

  const cards = new Map<string, string[]>();
  for (const uid of laidOut) {
    const unit = units.get(uid);
    if (!unit) continue;
    cards.set(uid, orderFn(unit));
  }

  // 合并后的亲子连线（同一父母单元的双亲对同一子女只算一条）
  const edges: OptEdge[] = [];
  const edgeSeen = new Set<string>();
  for (const uid of laidOut) {
    const unit = units.get(uid);
    if (!unit) continue;
    for (const pid of [unit.personId, ...unit.spouseIds]) {
      const person = persons[pid];
      if (!person) continue;
      for (const cid of person.childrenIds) {
        const child = persons[cid];
        if (!child) continue;
        const cuId = personToUnit.get(cid);
        if (!cuId || !laidSet.has(cuId) || cuId === uid) continue;
        const parentsInUnit = child.parentIds.filter((parId) => {
          if (!persons[parId]) return false;
          return personToUnit.get(parId) === uid;
        });
        const aCard = parentsInUnit.length >= 2 ? null : pid;
        const key = `${uid}|${aCard ?? ''}|${cid}`;
        if (edgeSeen.has(key)) continue;
        edgeSeen.add(key);
        edges.push({ au: uid, aCard, childPid: cid, bu: cuId });
      }
    }
  }

  // 同胞连边（同一父母单元下的子女单元链），保证兄弟姐妹尽量相邻
  const parentChildren = new Map<string, Set<string>>();
  for (const uid of laidOut) {
    const unit = units.get(uid);
    if (!unit) continue;
    for (const pid of [unit.personId, ...unit.spouseIds]) {
      const p = persons[pid];
      if (!p) continue;
      for (const parId of p.parentIds) {
        const pu = personToUnit.get(parId);
        if (!pu || pu === uid || !laidSet.has(pu)) continue;
        if (!parentChildren.has(pu)) parentChildren.set(pu, new Set());
        parentChildren.get(pu)!.add(uid);
      }
    }
  }
  const sibLinks: SibLink[] = [];
  for (const childSet of parentChildren.values()) {
    const ordered = [...childSet].sort((a, b) => {
      const dx = positions.get(a)!.x - positions.get(b)!.x;
      if (Math.abs(dx) > 1e-6) return dx;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    for (let i = 0; i < ordered.length - 1; i++) {
      if (ordered[i] !== ordered[i + 1]) {
        sibLinks.push({ a: ordered[i], b: ordered[i + 1], w: SIBLING_WEIGHT });
      }
    }
  }

  // 按世代分行，行内按当前 x 排序
  const rowMap = new Map<number, string[]>();
  for (const uid of laidOut) {
    const pos = positions.get(uid)!;
    const key = Math.round(pos.y * 1000);
    if (!rowMap.has(key)) rowMap.set(key, []);
    rowMap.get(key)!.push(uid);
  }
  const rows = [...rowMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([y, ids]) => ({
      y,
      ids: ids.sort((a, b) => positions.get(a)!.x - positions.get(b)!.x),
    }));
  const rowOfUnit = new Map<string, number>();
  rows.forEach((row, idx) => row.ids.forEach((uid) => rowOfUnit.set(uid, idx)));
  const rowIds = rows.map((row) => [...row.ids]);

  // 预计算每个单元的关联边/同胞邻接，加速评估
  const childEdgeIdx = new Map<string, number[]>();
  const parentEdgeIdx = new Map<string, number[]>();
  for (const uid of laidOut) {
    childEdgeIdx.set(uid, []);
    parentEdgeIdx.set(uid, []);
  }
  edges.forEach((e, i) => {
    childEdgeIdx.get(e.bu)?.push(i);
    parentEdgeIdx.get(e.au)?.push(i);
  });
  const sibAdj = new Map<string, { other: string; w: number }[]>();
  for (const uid of laidOut) sibAdj.set(uid, []);
  for (const s of sibLinks) {
    sibAdj.get(s.a)?.push({ other: s.b, w: s.w });
    sibAdj.get(s.b)?.push({ other: s.a, w: s.w });
  }

  const evaluate = (orders: string[][], cardsMap: Map<string, string[]>, iters: number) => {
    const centers = new Map<string, number>();
    for (let ri = 0; ri < rows.length; ri++) {
      let cursor = 0;
      for (const uid of orders[ri]) {
        const w = unitWidth(units.get(uid)!);
        centers.set(uid, cursor + w / 2);
        cursor += w + nodesep;
      }
    }
    const offOf = (uid: string, pid: string) => {
      const order = cardsMap.get(uid) || [];
      const idx = Math.max(0, order.indexOf(pid));
      return -unitWidth(units.get(uid)!) / 2 + idx * (cardWidth + coupleGap) + cardWidth / 2;
    };
    for (let it = 0; it < iters; it++) {
      for (let ri = 0; ri < rows.length; ri++) {
        const us = orders[ri];
        const n = us.length;
        if (n === 0) continue;
        const offsets: number[] = [];
        let offset = 0;
        for (let i = 0; i < n; i++) {
          if (i > 0) offset += unitWidth(units.get(us[i - 1])!) + nodesep;
          offsets.push(offset);
        }
        const desired: number[] = [];
        for (let i = 0; i < n; i++) {
          const u = us[i];
          let tw = 0;
          let sumv = 0;
          for (const ei of childEdgeIdx.get(u)!) {
            const e = edges[ei];
            const cOff = offOf(e.bu, e.childPid);
            tw += 1;
            sumv +=
              e.aCard === null
                ? centers.get(e.au)! - cOff
                : centers.get(e.au)! + offOf(e.au, e.aCard) - cOff;
          }
          for (const ei of parentEdgeIdx.get(u)!) {
            const e = edges[ei];
            const childCenter = centers.get(e.bu)! + offOf(e.bu, e.childPid);
            tw += 1;
            sumv += e.aCard === null ? childCenter : childCenter - offOf(e.au, e.aCard);
          }
          for (const s of sibAdj.get(u)!) {
            tw += s.w;
            sumv += centers.get(s.other)! * s.w;
          }
          desired.push(tw === 0 ? centers.get(u)! : sumv / tw);
        }
        const shifted = desired.map(
          (c, i) => c - offsets[i] - unitWidth(units.get(us[i])!) / 2,
        );
        // isotonic regression（非递减）：保持顺序与最小间距
        const blocks: { sum: number; count: number }[] = [];
        for (const v of shifted) {
          let block = { sum: v, count: 1 };
          while (
            blocks.length > 0 &&
            blocks[blocks.length - 1].sum / blocks[blocks.length - 1].count >
              block.sum / block.count
          ) {
            const prev = blocks.pop()!;
            block = { sum: prev.sum + block.sum, count: prev.count + block.count };
          }
          blocks.push(block);
        }
        let cursorIdx = 0;
        for (const b of blocks) {
          const val = b.sum / b.count;
          for (let k = 0; k < b.count; k++) {
            const i = cursorIdx + k;
            centers.set(us[i], val + offsets[i] + unitWidth(units.get(us[i])!) / 2);
          }
          cursorIdx += b.count;
        }
      }
    }

    let length = 0;
    const grouped = new Map<
      string,
      { ax: number; bx: number; aKey: string; bKey: string }[]
    >();
    for (const e of edges) {
      const ax =
        e.aCard === null ? centers.get(e.au)! : centers.get(e.au)! + offOf(e.au, e.aCard);
      const bx = centers.get(e.bu)! + offOf(e.bu, e.childPid);
      length += Math.abs(ax - bx);
      const ra = rowOfUnit.get(e.au)!;
      const rb = rowOfUnit.get(e.bu)!;
      if (Math.abs(ra - rb) !== 1) continue;
      const topFirst = ra < rb;
      const key = topFirst ? `${ra}-${rb}` : `${rb}-${ra}`;
      const point = topFirst
        ? { ax, bx, aKey: `${e.au}|${e.aCard ?? ''}`, bKey: e.childPid }
        : { ax: bx, bx: ax, aKey: e.childPid, bKey: `${e.au}|${e.aCard ?? ''}` };
      const arr = grouped.get(key);
      if (arr) arr.push(point);
      else grouped.set(key, [point]);
    }
    let crossings = 0;
    for (const arr of grouped.values()) {
      for (let i = 0; i < arr.length; i++) {
        const p1 = arr[i];
        for (let j = i + 1; j < arr.length; j++) {
          const p2 = arr[j];
          if (p1.aKey === p2.aKey || p1.bKey === p2.bKey) continue;
          if (Math.abs(p1.ax - p2.ax) < 1e-6 || Math.abs(p1.bx - p2.bx) < 1e-6) continue;
          if ((p1.ax - p2.ax) * (p1.bx - p2.bx) < 0) crossings += 1;
        }
      }
    }
    let sib = 0;
    for (const s of sibLinks) {
      sib += s.w * Math.abs(centers.get(s.a)! - centers.get(s.b)!);
    }
    return { score: length + sib + CROSSING_WEIGHT * crossings, centers };
  };

  const cloneOrders = (src: string[][]) => src.map((row) => [...row]);
  const cloneCards = (src: Map<string, string[]>) => {
    const map = new Map<string, string[]>();
    for (const [k, v] of src) map.set(k, [...v]);
    return map;
  };

  const swapRows = rows.map((_, i) => i).filter((i) => rowIds[i].length >= 2);
  const multiCardUnits = laidOut.filter((uid) => (cards.get(uid)?.length ?? 0) >= 2);
  const polishRounds = laidOut.length > 120 ? 2 : 4;

  // 局部搜索：同代单元两两交换 + 单元内部卡片交换，能降低目标函数就保留
  const polish = (startOrders: string[][], startCards: Map<string, string[]>) => {
    const orders = cloneOrders(startOrders);
    const cardsMap = cloneCards(startCards);
    let bestScore = evaluate(orders, cardsMap, 18).score;
    for (let round = 0; round < polishRounds; round++) {
      let improved = false;
      for (const ri of swapRows) {
        const n = orders[ri].length;
        const maxSpan = n <= 20 ? n : 5;
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < Math.min(n, i + maxSpan); j++) {
            const row = orders[ri];
            const tmp = row[i];
            row[i] = row[j];
            row[j] = tmp;
            const res = evaluate(orders, cardsMap, 18);
            if (res.score < bestScore - 0.5) {
              bestScore = res.score;
              improved = true;
            } else {
              row[j] = row[i];
              row[i] = tmp;
            }
          }
        }
      }
      for (const u of multiCardUnits) {
        const list = cardsMap.get(u)!;
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const tmp = list[i];
            list[i] = list[j];
            list[j] = tmp;
            const res = evaluate(orders, cardsMap, 18);
            if (res.score < bestScore - 0.5) {
              bestScore = res.score;
              improved = true;
            } else {
              list[j] = list[i];
              list[i] = tmp;
            }
          }
        }
      }
      if (!improved) break;
    }
    return { orders, cardsMap, score: bestScore };
  };

  // 候选起点：当前顺序 + 把某一支家族（根及其所有后代）整体移到最右侧。
  // 整支家族换位相当于整体互换左右，能大幅减少跨家族联姻长线（如李家独屋→李占云）的交叉。
  const seedList: string[][][] = [cloneOrders(rowIds)];
  const rootUnits = rows.length > 0 ? rows[0].ids : [];
  const branchCandidates: { size: number; orders: string[][] }[] = [];
  for (const rootId of rootUnits) {
    const branch = new Set<string>();
    const queue = [rootId];
    while (queue.length > 0) {
      const cur = queue.pop()!;
      if (branch.has(cur)) continue;
      branch.add(cur);
      const kids = parentChildren.get(cur);
      if (kids) {
        for (const c of kids) if (!branch.has(c)) queue.push(c);
      }
    }
    if (branch.size <= 1) continue;
    const orders = rowIds.map((row) => [
      ...row.filter((u) => !branch.has(u)),
      ...row.filter((u) => branch.has(u)),
    ]);
    branchCandidates.push({ size: branch.size, orders });
  }
  branchCandidates.sort((a, b) => b.size - a.size);
  for (const cand of branchCandidates.slice(0, 4)) {
    seedList.push(cand.orders);
  }

  let bestOrders = cloneOrders(rowIds);
  let bestCards = cloneCards(cards);
  let bestScore = Infinity;
  for (const seed of seedList) {
    const res = polish(seed, cards);
    if (res.score < bestScore - 0.5) {
      bestScore = res.score;
      bestOrders = res.orders;
      bestCards = res.cardsMap;
    }
  }

  const final = evaluate(bestOrders, bestCards, 45);
  for (let ri = 0; ri < rows.length; ri++) {
    for (const uid of bestOrders[ri]) {
      positions.set(uid, {
        x: final.centers.get(uid)! - unitWidth(units.get(uid)!) / 2,
        y: positions.get(uid)!.y,
      });
    }
  }
  let minX = Infinity;
  for (const pos of positions.values()) {
    if (pos.x < minX) minX = pos.x;
  }
  if (Number.isFinite(minX) && minX !== 0) {
    for (const pos of positions.values()) pos.x -= minX;
  }
  return bestCards;
}
