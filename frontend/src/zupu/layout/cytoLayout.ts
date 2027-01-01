import type { Person } from '../types';

export interface CytoNode {
  id: string;
  person: Person;
  x: number;
  y: number;
  r: number;
  degree: number;
}

export interface CytoEdge {
  key: string;
  source: string;
  target: string;
  kind: 'parent' | 'spouse';
  /** 亲子线合并：双亲时从 source 与 sourceSpouse 的中点引出 */
  sourceSpouse?: string;
}

export interface CytoGraph {
  nodes: CytoNode[];
  edges: CytoEdge[];
}

/**
 * Cytoscape 风格的关系网络布局：
 * - 每个人是一个节点，夫妻关系与亲子关系都是连线；节点半径按「相关线条数」（度数）线性映射；
 * - 自动选取偏心距最小（离最远家庭单元最近）的夫妻/节点作为圆心——当前数据即 严俊–夏宇；
 * - 以圆心为中心按图上跳数分层（同心圆环），每层节点按父辈方向排序并均匀扇开，夫妻始终相邻；
 * - 最后在层内做确定性顺序交换、圆环角度微调与夫妻互换，尽量消除交叉并保证不重叠。
 */
export function computeCytoGraph(persons: Record<string, Person>): CytoGraph {
  const personList = Object.values(persons).sort((a, b) => {
    const ga = a.generation ?? 1;
    const gb = b.generation ?? 1;
    if (ga !== gb) return ga - gb;
    const ba = a.birthYear ?? 9999;
    const bb = b.birthYear ?? 9999;
    if (ba !== bb) return ba - bb;
    const na = a.name ?? '';
    const nb = b.name ?? '';
    if (na !== nb) return na.localeCompare(nb);
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  if (personList.length === 0) return { nodes: [], edges: [] };
  const orderIndex = new Map(personList.map((p, i) => [p.id, i]));

  // ---------- 1. 关系边：夫妻去重 + 双亲对同一子女合并为一条线 ----------
  const spousePairs: { a: string; b: string }[] = [];
  const spouseSeen = new Set<string>();
  for (const person of personList) {
    for (const sid of person.spouseIds || []) {
      if (!persons[sid] || sid === person.id) continue;
      const key = person.id < sid ? `${person.id}|${sid}` : `${sid}|${person.id}`;
      if (spouseSeen.has(key)) continue;
      spouseSeen.add(key);
      const [a, b] = person.id < sid ? [person.id, sid] : [sid, person.id];
      spousePairs.push({ a, b });
    }
  }
  const partnerOf = new Map<string, string>();
  for (const pair of spousePairs) {
    if (!partnerOf.has(pair.a)) partnerOf.set(pair.a, pair.b);
    if (!partnerOf.has(pair.b)) partnerOf.set(pair.b, pair.a);
  }

  const edgeList: CytoEdge[] = [];
  const edgeSeen = new Set<string>();
  for (const pair of spousePairs) {
    edgeList.push({
      key: `s|${pair.a}|${pair.b}`,
      source: pair.a,
      target: pair.b,
      kind: 'spouse',
    });
  }
  for (const person of personList) {
    const rawParents = (person.parentIds || []).filter(
      (pid) => persons[pid] && pid !== person.id,
    );
    const parents = [...new Set(rawParents)].sort();
    const used = new Set<string>();
    for (const parId of parents) {
      if (used.has(parId)) continue;
      const spouse = partnerOf.get(parId);
      if (spouse && parents.includes(spouse) && !used.has(spouse)) {
        used.add(parId);
        used.add(spouse);
        const a = parId < spouse ? parId : spouse;
        const b = parId < spouse ? spouse : parId;
        const key = `p|${a}|${b}|${person.id}`;
        if (edgeSeen.has(key)) continue;
        edgeSeen.add(key);
        edgeList.push({ key, source: a, target: person.id, kind: 'parent', sourceSpouse: b });
      } else {
        used.add(parId);
        const key = `p|${parId}|${person.id}`;
        if (edgeSeen.has(key)) continue;
        edgeSeen.add(key);
        edgeList.push({ key, source: parId, target: person.id, kind: 'parent' });
      }
    }
  }

  // ---------- 2. 度数 -> 节点半径 ----------
  const degree = new Map<string, number>();
  for (const person of personList) degree.set(person.id, 0);
  const bumpDegree = (id: string) => degree.set(id, (degree.get(id) || 0) + 1);
  for (const edge of edgeList) {
    if (edge.kind === 'spouse') {
      bumpDegree(edge.source);
      bumpDegree(edge.target);
    } else {
      bumpDegree(edge.target);
      bumpDegree(edge.source);
      if (edge.sourceSpouse) bumpDegree(edge.sourceSpouse);
    }
  }
  const radiusOf = (deg: number) => Math.min(52, Math.round(16 + deg * 4));
  const radii = new Map<string, number>();
  const degs = new Map<string, number>();
  for (const person of personList) {
    const deg = degree.get(person.id) || 0;
    degs.set(person.id, deg);
    radii.set(person.id, radiusOf(deg));
  }

  // ---------- 3. 家庭单元（夫妻视为整体，保证相邻） ----------
  const unitRoot = new Map<string, string>();
  for (const person of personList) unitRoot.set(person.id, person.id);
  const findUnit = (id: string): string => {
    let cur = id;
    while (unitRoot.get(cur)! !== cur) cur = unitRoot.get(cur)!;
    let node = id;
    while (unitRoot.get(node)! !== cur) {
      const next = unitRoot.get(node)!;
      unitRoot.set(node, cur);
      node = next;
    }
    return cur;
  };
  for (const pair of spousePairs) {
    const ra = findUnit(pair.a);
    const rb = findUnit(pair.b);
    if (ra !== rb) unitRoot.set(rb, ra);
  }
  const unitOf = new Map<string, string>();
  const unitMembers = new Map<string, string[]>();
  for (const person of personList) {
    const root = findUnit(person.id);
    unitOf.set(person.id, root);
    const arr = unitMembers.get(root);
    if (arr) arr.push(person.id);
    else unitMembers.set(root, [person.id]);
  }
  for (const arr of unitMembers.values()) {
    arr.sort((a, b) => {
      const pa = persons[a];
      const pb = persons[b];
      const ga = pa.gender === 'male' ? 0 : pa.gender === 'female' ? 1 : 2;
      const gb = pb.gender === 'male' ? 0 : pb.gender === 'female' ? 1 : 2;
      if (ga !== gb) return ga - gb;
      return (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0);
    });
  }
  const unitIds = [...unitMembers.keys()].sort(
    (a, b) =>
      (orderIndex.get(unitMembers.get(a)![0]) ?? 0) -
      (orderIndex.get(unitMembers.get(b)![0]) ?? 0),
  );

  // 单元级邻接 + 连接节点（按父辈/子嗣方向排角度）
  const unitAdj = new Map<string, Set<string>>();
  const relations = new Map<string, { other: string; otherNode: string }[]>();
  for (const uid of unitIds) {
    unitAdj.set(uid, new Set());
    relations.set(uid, []);
  }
  const addRelation = (from: string, to: string, otherNode: string) => {
    if (from === to) return;
    unitAdj.get(from)!.add(to);
    unitAdj.get(to)!.add(from);
    relations.get(from)!.push({ other: to, otherNode });
  };
  for (const edge of edgeList) {
    if (edge.kind === 'spouse') continue;
    const cu = unitOf.get(edge.target)!;
    const puA = unitOf.get(edge.source)!;
    const puB = edge.sourceSpouse ? unitOf.get(edge.sourceSpouse)! : null;
    addRelation(cu, puA, edge.source);
    if (puB && puB !== puA) addRelation(cu, puB, edge.sourceSpouse!);
    addRelation(puA, cu, edge.target);
    if (puB && puB !== puA) addRelation(puB, cu, edge.target);
  }

  // ---------- 4. 选中心：偏心距最小（离最远单元最近） ----------
  const bfsFrom = (start: string) => {
    const dist = new Map<string, number>([[start, 0]]);
    const queue: string[] = [start];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const d = dist.get(cur)!;
      for (const nb of unitAdj.get(cur) || []) {
        if (!dist.has(nb)) {
          dist.set(nb, d + 1);
          queue.push(nb);
        }
      }
    }
    return dist;
  };
  let centerUnit = unitIds[0];
  let bestKey: [number, number, number, number] | null = null;
  for (let i = 0; i < unitIds.length; i++) {
    const uid = unitIds[i];
    const dist = bfsFrom(uid);
    let ecc = 0;
    let sum = 0;
    for (const d of dist.values()) {
      if (d > ecc) ecc = d;
      sum += d;
    }
    const key: [number, number, number, number] = [-dist.size, ecc, sum, i];
    if (
      !bestKey ||
      key[0] < bestKey[0] ||
      (key[0] === bestKey[0] && key[1] < bestKey[1]) ||
      (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] < bestKey[2]) ||
      (key[0] === bestKey[0] &&
        key[1] === bestKey[1] &&
        key[2] === bestKey[2] &&
        key[3] < bestKey[3])
    ) {
      bestKey = key;
      centerUnit = uid;
    }
  }

  // ---------- 5. 分层（BFS 跳数） ----------
  const ringOfUnit = new Map<string, number>();
  const centerDist = bfsFrom(centerUnit);
  for (const [uid, d] of centerDist) ringOfUnit.set(uid, d);
  let maxRing = 0;
  for (const d of ringOfUnit.values()) if (d > maxRing) maxRing = d;
  for (const uid of unitIds) {
    if (ringOfUnit.has(uid)) continue;
    const localDist = bfsFrom(uid);
    const baseRing = maxRing + 2;
    let localMax = 0;
    for (const [u2, d] of localDist) {
      if (!ringOfUnit.has(u2)) {
        ringOfUnit.set(u2, baseRing + d);
        if (baseRing + d > localMax) localMax = baseRing + d;
      }
    }
    if (localMax > maxRing) maxRing = localMax;
  }

  const pos = new Map<string, { x: number; y: number }>();
  const unitCenterOf = (ids: string[]) => {
    let x = 0;
    let y = 0;
    for (const id of ids) {
      const p = pos.get(id)!;
      x += p.x;
      y += p.y;
    }
    return { x: x / ids.length, y: y / ids.length };
  };

  // 圆心单元横向摆放在原点两侧
  const centerMembers = unitMembers.get(centerUnit)!;
  {
    const widths = centerMembers.map((id) => radii.get(id)! * 2);
    const total = widths.reduce((s, w) => s + w, 0) + 26 * (centerMembers.length - 1);
    let cursor = -total / 2;
    centerMembers.forEach((id, i) => {
      const r = radii.get(id)!;
      pos.set(id, { x: cursor + r, y: 0 });
      cursor += widths[i] + 26;
    });
  }

  const ringUnits = new Map<number, string[]>();
  for (const uid of unitIds) {
    const ring = ringOfUnit.get(uid)!;
    if (ring === 0) continue;
    const arr = ringUnits.get(ring);
    if (arr) arr.push(uid);
    else ringUnits.set(ring, [uid]);
  }

  interface RingState {
    ring: number;
    radius: number;
    order: string[];
    blockWidths: Map<string, number>;
    gapAngle: number;
    startAngle: number;
  }
  const ringStates: RingState[] = [];

  const placeRing = (st: RingState) => {
    let cursor = st.startAngle;
    for (const uid of st.order) {
      const members = unitMembers.get(uid)!;
      for (let mi = 0; mi < members.length; mi++) {
        const id = members[mi];
        const r = radii.get(id)!;
        const a = cursor + r / st.radius;
        pos.set(id, { x: Math.cos(a) * st.radius, y: Math.sin(a) * st.radius });
        cursor += (r * 2) / st.radius;
        if (mi < members.length - 1) cursor += 26 / st.radius;
      }
      cursor += st.gapAngle;
    }
  };

  let prevRadiusPx = 0;
  let prevMaxR = Math.max(...centerMembers.map((id) => radii.get(id)!));
  const maxMemberRadius = (uid: string) => {
    let m = 0;
    for (const id of unitMembers.get(uid)!) {
      const r = radii.get(id)!;
      if (r > m) m = r;
    }
    return m;
  };

  for (let ring = 1; ring <= maxRing; ring++) {
    const units = ringUnits.get(ring);
    if (!units || units.length === 0) continue;
    const maxRk = Math.max(...units.map((uid) => maxMemberRadius(uid)));
    const blockWidths = new Map<string, number>();
    let sumBlocks = 0;
    for (const uid of units) {
      const members = unitMembers.get(uid)!;
      let bw = 0;
      members.forEach((id, i) => {
        bw += radii.get(id)! * 2;
        if (i > 0) bw += 26;
      });
      blockWidths.set(uid, bw);
      sumBlocks += bw;
    }
    const minGapPx = 50;
    const radiusPx = Math.max(
      prevRadiusPx + prevMaxR + maxRk + 52,
      (sumBlocks + units.length * minGapPx) / (Math.PI * 2),
    );

    // 期望角度：朝向上一层相连亲属的位置方向
    const desired = units.map((uid, idx) => {
      let vx = 0;
      let vy = 0;
      let cnt = 0;
      for (const rel of relations.get(uid) || []) {
        const otherRing = ringOfUnit.get(rel.other);
        if (otherRing == null || otherRing >= ring) continue;
        const p = pos.get(rel.otherNode);
        if (!p) continue;
        const len = Math.hypot(p.x, p.y);
        if (len < 0.01) continue;
        vx += p.x / len;
        vy += p.y / len;
        cnt += 1;
      }
      return cnt === 0 ? (idx / units.length) * Math.PI * 2 : Math.atan2(vy, vx);
    });

    const order = units
      .map((_, idx) => idx)
      .sort((a, b) => desired[a] - desired[b] || a - b)
      .map((idx) => units[idx]);
    const totalBlockAngle = sumBlocks / radiusPx;
    const gapAngle = Math.max(0, (Math.PI * 2 - totalBlockAngle) / units.length);

    // 计算每个单元的基准中心角，然后用加权圆周平均求整体旋转角
    const baseCenter = new Map<string, number>();
    let cursor = 0;
    for (const uid of order) {
      const bw = blockWidths.get(uid)!;
      baseCenter.set(uid, cursor + bw / radiusPx / 2);
      cursor += bw / radiusPx + gapAngle;
    }
    let rotX = 0;
    let rotY = 0;
    units.forEach((uid, idx) => {
      const diff = desired[idx] - baseCenter.get(uid)!;
      const w = blockWidths.get(uid)!;
      rotX += Math.cos(diff) * w;
      rotY += Math.sin(diff) * w;
    });
    const rotation = Math.hypot(rotX, rotY) > 0.01 ? Math.atan2(rotY, rotX) : 0;

    const st: RingState = {
      ring,
      radius: radiusPx,
      order,
      blockWidths,
      gapAngle,
      startAngle: rotation,
    };
    placeRing(st);
    ringStates.push(st);
    prevRadiusPx = radiusPx;
    prevMaxR = maxRk;
  }

  // ---------- 6. 交叉/角度优化 ----------
  const edgeTouches = edgeList.map((edge) => {
    const set = new Set<string>([edge.source, edge.target]);
    if (edge.sourceSpouse) set.add(edge.sourceSpouse);
    return set;
  });
  const segmentOf = (edge: CytoEdge) => {
    const t = pos.get(edge.target)!;
    if (edge.kind === 'spouse') {
      const s = pos.get(edge.source)!;
      return { x1: s.x, y1: s.y, x2: t.x, y2: t.y };
    }
    if (edge.sourceSpouse) {
      const s = pos.get(edge.source)!;
      const sp = pos.get(edge.sourceSpouse)!;
      return { x1: (s.x + sp.x) / 2, y1: (s.y + sp.y) / 2, x2: t.x, y2: t.y };
    }
    const s = pos.get(edge.source)!;
    return { x1: s.x, y1: s.y, x2: t.x, y2: t.y };
  };
  const countCrossings = () => {
    const segs = edgeList.map(segmentOf);
    let count = 0;
    for (let i = 0; i < segs.length; i++) {
      const s1 = segs[i];
      const t1 = edgeTouches[i];
      for (let j = i + 1; j < segs.length; j++) {
        const t2 = edgeTouches[j];
        let shared = false;
        for (const id of t1) {
          if (t2.has(id)) {
            shared = true;
            break;
          }
        }
        if (shared) continue;
        const s2 = segs[j];
        const d1 =
          (s1.x2 - s1.x1) * (s2.y2 - s1.y1) - (s1.y2 - s1.y1) * (s2.x2 - s1.x1);
        const d2 =
          (s1.x2 - s1.x1) * (s2.y1 - s1.y1) - (s1.y2 - s1.y1) * (s2.x1 - s1.x1);
        const d3 =
          (s2.x2 - s2.x1) * (s1.y1 - s2.y1) - (s2.y2 - s2.y1) * (s1.x1 - s2.x1);
        const d4 =
          (s2.x2 - s2.x1) * (s1.y2 - s2.y1) - (s2.y2 - s2.y1) * (s1.x2 - s2.x1);
        if (
          ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
          ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
        ) {
          count += 1;
        }
      }
    }
    return count;
  };
  const separateOverlapsOnce = () => {
    let moved = false;
    for (let i = 0; i < personList.length; i++) {
      const pa = pos.get(personList[i].id)!;
      const ra = radii.get(personList[i].id)!;
      for (let j = i + 1; j < personList.length; j++) {
        const pb = pos.get(personList[j].id)!;
        const minDist = ra + radii.get(personList[j].id)! + 14;
        let dx = pb.x - pa.x;
        let dy = pb.y - pa.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        if (d < 0.01) {
          dx = 1;
          dy = 0.5;
          d = Math.hypot(dx, dy);
        }
        const ux = dx / d;
        const uy = dy / d;
        const push = (minDist - d) / 2 + 0.5;
        pa.x -= ux * push;
        pa.y -= uy * push;
        pb.x += ux * push;
        pb.y += uy * push;
        moved = true;
      }
    }
    return moved;
  };
  const layoutCost = () => {
    const segs = edgeList.map(segmentOf);
    const crossings = countCrossings();
    let overlap = 0;
    for (let i = 0; i < personList.length; i++) {
      const pa = pos.get(personList[i].id)!;
      const ra = radii.get(personList[i].id)!;
      for (let j = i + 1; j < personList.length; j++) {
        const pb = pos.get(personList[j].id)!;
        const gap =
          Math.hypot(pa.x - pb.x, pa.y - pb.y) - ra - radii.get(personList[j].id)!;
        if (gap < 6) overlap += 6 - gap;
      }
    }
    let spouseGap = 0;
    for (const pair of spousePairs) {
      const pa = pos.get(pair.a)!;
      const pb = pos.get(pair.b)!;
      const gap =
        Math.hypot(pa.x - pb.x, pa.y - pb.y) - radii.get(pair.a)! - radii.get(pair.b)!;
      if (gap > 40) spouseGap += gap - 40;
    }
    let length = 0;
    for (const s of segs) length += Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    return crossings * 100000 + overlap * 400 + spouseGap * 300 + length * 0.02;
  };

  if (personList.length <= 70 && edgeList.length <= 220) {
    let bestCost = layoutCost();
    for (let round = 0; round < 6; round++) {
      let improved = false;
      // 层内单元交换（调整同一层上的先后角度，保持每层半径）
      for (const st of ringStates) {
        const n = st.order.length;
        if (n < 2) continue;
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const tmp = st.order[i];
            st.order[i] = st.order[j];
            st.order[j] = tmp;
            placeRing(st);
            const c = layoutCost();
            if (c < bestCost - 0.5) {
              bestCost = c;
              improved = true;
            } else {
              st.order[j] = st.order[i];
              st.order[i] = tmp;
              placeRing(st);
            }
          }
        }
        // 整层圆环旋转微调
        for (const step of [Math.PI / 12, Math.PI / 24]) {
          for (const dir of [1, -1]) {
            const before = st.startAngle;
            st.startAngle = before + dir * step;
            placeRing(st);
            const c = layoutCost();
            if (c < bestCost - 0.5) {
              bestCost = c;
              improved = true;
            } else {
              st.startAngle = before;
              placeRing(st);
            }
          }
        }
      }
      // 单元内部交换（夫妻顺序互换）
      for (const uid of unitIds) {
        const members = unitMembers.get(uid)!;
        if (members.length < 2) continue;
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            const a = pos.get(members[i])!;
            const b = pos.get(members[j])!;
            const tx = a.x;
            const ty = a.y;
            a.x = b.x;
            a.y = b.y;
            b.x = tx;
            b.y = ty;
            const c = layoutCost();
            if (c < bestCost - 0.5) {
              bestCost = c;
              improved = true;
            } else {
              const tx2 = a.x;
              const ty2 = a.y;
              a.x = b.x;
              a.y = b.y;
              b.x = tx2;
              b.y = ty2;
            }
          }
        }
      }
      if (!improved) break;
    }
    for (let pass = 0; pass < 20; pass++) {
      if (!separateOverlapsOnce()) break;
    }
  } else {
    for (let pass = 0; pass < 30; pass++) {
      if (!separateOverlapsOnce()) break;
    }
  }

  // 居中
  let cx = 0;
  let cy = 0;
  for (const person of personList) {
    const p = pos.get(person.id)!;
    cx += p.x;
    cy += p.y;
  }
  cx /= personList.length;
  cy /= personList.length;
  for (const person of personList) {
    const p = pos.get(person.id)!;
    p.x -= cx;
    p.y -= cy;
  }

  return {
    nodes: personList.map((person) => {
      const { x, y } = pos.get(person.id)!;
      return {
        id: person.id,
        person,
        x,
        y,
        r: radii.get(person.id)!,
        degree: degs.get(person.id)!,
      };
    }),
    edges: edgeList,
  };
}
