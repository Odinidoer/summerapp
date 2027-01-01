import type { Person } from '../types';
import { isEnglish } from '../i18n';
import dagre from '@dagrejs/dagre';
import { optimizeDagCards } from './dagOptimizer';

export type LayoutOrientation = 'TB' | 'LR';

export interface FamilyUnit {
  id: string;
  personId: string;
  spouseIds: string[];
  childrenUnitIds: string[];
  generation: number;
  collapsed: boolean;
}

export interface CrossTreeLink {
  parentUnitId: string;
  childPersonId: string;
}

export interface LayoutResult {
  units: Map<string, FamilyUnit>;
  positions: Map<string, { x: number; y: number }>;
  personToUnit: Map<string, string>;
  rootUnitIds: string[];
  effectiveRootIds: string[];
  crossTreeLinks: CrossTreeLink[];
  crossTreeParentUnits: Set<string>;
  minGen: number;
  maxGen: number;
  /** 每个家庭单元内部的卡片排列顺序（图谱模式下经过距离/交叉优化） */
  cardOrders: Map<string, string[]>;
}

const CARD_WIDTH_ZH = 64;
const CARD_HEIGHT_ZH = 100;
const CARD_WIDTH_EN = 100;
const CARD_HEIGHT_EN = 72;
// 「层级」模式下适当放大间距，避免同辈/代际过于紧凑
const SIBLING_GAP = 40;
const COUPLE_GAP = 10;
const V_GAP = 70;

export function getCardSize(): { width: number; height: number } {
  if (isEnglish()) return { width: CARD_WIDTH_EN, height: CARD_HEIGHT_EN };
  return { width: CARD_WIDTH_ZH, height: CARD_HEIGHT_ZH };
}

export function getLayoutConstants() {
  const { width: CARD_WIDTH, height: CARD_HEIGHT } = getCardSize();
  return { CARD_WIDTH, CARD_HEIGHT, H_GAP: SIBLING_GAP, V_GAP, COUPLE_GAP };
}

function unitWidthOf(unit: FamilyUnit, crossSize: number): number {
  const totalPersons = 1 + unit.spouseIds.length;
  return crossSize * totalPersons + COUPLE_GAP * (totalPersons - 1);
}

/**
 * Given a person and their spouseIds, compute the ordered list of person IDs
 * for rendering in a unit: male(s) on left, female(s) on right.
 * Within same gender, preserve spouseOrder (manual ordering).
 */
export function computeUnitPersonOrder(
  primaryId: string,
  spouseIdsList: string[],
  persons: Record<string, Person>,
  spouseOrder?: Record<string, string[]>,
): string[] {
  const allIds = [primaryId, ...spouseIdsList];
  const males: string[] = [];
  const females: string[] = [];
  const unknowns: string[] = [];

  for (const id of allIds) {
    const p = persons[id];
    if (!p) continue;
    if (p.gender === 'male') males.push(id);
    else if (p.gender === 'female') females.push(id);
    else unknowns.push(id);
  }

  const manualOrder = spouseOrder?.[primaryId];
  const orderIndex = (id: string) => {
    if (!manualOrder) return 999;
    const idx = manualOrder.indexOf(id);
    return idx === -1 ? 999 : idx;
  };

  males.sort((a, b) => {
    if (a === primaryId) return -1;
    if (b === primaryId) return 1;
    return orderIndex(a) - orderIndex(b);
  });
  females.sort((a, b) => {
    if (a === primaryId) return 1;
    if (b === primaryId) return -1;
    return orderIndex(a) - orderIndex(b);
  });
  unknowns.sort((a, b) => orderIndex(a) - orderIndex(b));

  return [...males, ...unknowns, ...females];
}

export function computeLayout(
  persons: Record<string, Person>,
  siblingOrder?: Record<string, string[]>,
  layoutMode: 'tree' | 'ring' | 'dag' = 'tree',
  orientation: LayoutOrientation = 'TB',
  spouseOrder?: Record<string, string[]>,
): LayoutResult {
  // 逻辑坐标系：TB（纵向）模式下世代轴为 Y，LR（横向）模式下世代轴为 X。
  // LR 先在逻辑坐标系里沿用原纵向算法（逻辑卡尺寸即纵版卡尺寸），最后再转置坐标：
  // 转置后卡片物理尺寸也变为横版（卡宽=逻辑卡高，卡高=逻辑卡宽）。
  const physical = getCardSize();
  const CARD_WIDTH = physical.width;
  const CARD_HEIGHT = physical.height;
  const unitWidth = (unit: FamilyUnit) => unitWidthOf(unit, CARD_WIDTH);
  let optimizedDagCards: Map<string, string[]> | null = null;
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
  if (personList.length === 0) {
    return { units: new Map(), positions: new Map(), personToUnit: new Map(), rootUnitIds: [], effectiveRootIds: [], crossTreeLinks: [], crossTreeParentUnits: new Set(), minGen: 0, maxGen: 0, cardOrders: new Map() };
  }

  const units = new Map<string, FamilyUnit>();
  const personToUnit = new Map<string, string>();
  const visited = new Set<string>();

  function chooseUnitPrimary(ids: string[]): string {
    return [...ids].sort((a, b) => {
      const pa = persons[a];
      const pb = persons[b];
      const ha = pa && pa.parentIds.some((pid) => persons[pid]) ? 0 : 1;
      const hb = pb && pb.parentIds.some((pid) => persons[pid]) ? 0 : 1;
      if (ha !== hb) return ha - hb;
      const ga = pa?.gender === 'male' ? 0 : pa?.gender === 'female' ? 1 : 2;
      const gb = pb?.gender === 'male' ? 0 : pb?.gender === 'female' ? 1 : 2;
      if (ga !== gb) return ga - gb;
      return a < b ? -1 : a > b ? 1 : 0;
    })[0];
  }

  function getOrCreateUnit(personId: string): string {
    if (personToUnit.has(personId)) return personToUnit.get(personId)!;

    const person = persons[personId];
    if (!person) return '';

    for (const sid of person.spouseIds) {
      if (personToUnit.has(sid)) {
        const existingUnitId = personToUnit.get(sid)!;
        const existingUnit = units.get(existingUnitId)!;
        if (!existingUnit.spouseIds.includes(personId) && existingUnit.personId !== personId) {
          existingUnit.spouseIds.push(personId);
        }
        personToUnit.set(personId, existingUnitId);
        return existingUnitId;
      }
    }

    const candidates = [
      personId,
      ...person.spouseIds.filter((sid) => !personToUnit.has(sid) && persons[sid]),
    ].filter((id, idx, arr) => arr.indexOf(id) === idx);
    const primaryId = chooseUnitPrimary(candidates);
    const initialSpouseIds = candidates.filter((id) => id !== primaryId);

    const unit: FamilyUnit = {
      id: primaryId,
      personId: primaryId,
      spouseIds: initialSpouseIds,
      childrenUnitIds: [],
      generation: 0,
      collapsed: persons[primaryId].collapsed,
    };

    units.set(primaryId, unit);
    for (const id of candidates) {
      personToUnit.set(id, primaryId);
    }

    return primaryId;
  }

  for (const person of personList) {
    getOrCreateUnit(person.id);
  }

  const childOwner = new Map<string, string>();

  function findRoots(): string[] {
    const roots: string[] = [];
    const processed = new Set<string>();

    for (const person of personList) {
      if (processed.has(person.id)) continue;

      let ancestor = person;
      const chain = new Set<string>();
      while (true) {
        chain.add(ancestor.id);
        const parentId = ancestor.parentIds.find((pid) => persons[pid] && !chain.has(pid));
        if (!parentId) break;
        ancestor = persons[parentId];
      }

      if (processed.has(ancestor.id)) continue;

      const unitId = getOrCreateUnit(ancestor.id);
      if (!roots.includes(unitId)) {
        roots.push(unitId);
      }

      processed.add(ancestor.id);
      const unit = units.get(unitId);
      if (unit) {
        processed.add(unit.personId);
        for (const sid of unit.spouseIds) processed.add(sid);
      }
    }

    return roots;
  }

  const rootUnitIds = findRoots();

  function buildTree(unitId: string, generation: number) {
    const unit = units.get(unitId);
    if (!unit || visited.has(unitId)) return;
    visited.add(unitId);

    const primary = persons[unit.personId];
    unit.generation = primary?.generation ?? generation;

    if (!primary) return;

    const allChildrenIds = new Set<string>();
    for (const cid of primary.childrenIds) allChildrenIds.add(cid);
    for (const sid of unit.spouseIds) {
      const spouse = persons[sid];
      if (spouse) {
        for (const cid of spouse.childrenIds) allChildrenIds.add(cid);
      }
    }

    const sortedChildren = [...allChildrenIds]
      .filter((cid) => persons[cid])
      .sort((a, b) => {
        const manualOrder = siblingOrder?.[unit.personId];
        if (manualOrder) {
          const idxA = manualOrder.indexOf(a);
          const idxB = manualOrder.indexOf(b);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
        }
        return (persons[a].birthYear ?? 9999) - (persons[b].birthYear ?? 9999) || a.localeCompare(b);
      });

    for (const childId of sortedChildren) {
      const childUnitId = getOrCreateUnit(childId);
      if (childUnitId === unitId || childOwner.has(childUnitId)) continue;
      const childUnit = units.get(childUnitId);
      if (!childUnit) continue;

      // 若该家庭单元的主人物属于另一个父母家庭，则优先归到其血亲父母分支下，
      // 当前单元仅通过跨树虚线关联，避免同一对夫妻在两边重复布局。
      let primaryParentUnitId: string | null = null;
      const primaryPerson = persons[childUnit.personId];
      if (primaryPerson) {
        for (const pid of primaryPerson.parentIds) {
          const pu = personToUnit.get(pid);
          if (pu && pu !== childUnitId) {
            primaryParentUnitId = pu;
            break;
          }
        }
      }
      if (primaryParentUnitId && primaryParentUnitId !== unitId) continue;

      if (!unit.childrenUnitIds.includes(childUnitId)) {
        unit.childrenUnitIds.push(childUnitId);
      }
      childOwner.set(childUnitId, unitId);
    }

    if (!unit.collapsed) {
      for (const childUnitId of unit.childrenUnitIds) {
        buildTree(childUnitId, unit.generation + 1);
      }
    }
  }

  for (const rootId of rootUnitIds) {
    buildTree(rootId, 0);
  }

  const hiddenUnits = new Set<string>();

  function floodHideAllConnections(startPersonId: string, safePersons: Set<string>) {
    const toHide = new Set<string>();
    const queue = [startPersonId];

    while (queue.length > 0) {
      const pid = queue.pop()!;
      if (toHide.has(pid) || safePersons.has(pid)) continue;
      toHide.add(pid);

      const p = persons[pid];
      if (!p) continue;

      for (const sid of p.spouseIds) queue.push(sid);
      for (const cid of p.childrenIds) queue.push(cid);
      for (const parentId of p.parentIds) queue.push(parentId);
    }

    for (const pid of toHide) {
      const unitId = personToUnit.get(pid);
      if (unitId) hiddenUnits.add(unitId);
    }
  }

  for (const unit of units.values()) {
    // Build a safe set covering the entire unit + direct children persons,
    // so the upward-collapse flood never leaks into co-spouses or descendants.
    const buildUnitSafe = (u: FamilyUnit): Set<string> => {
      const safe = new Set<string>();
      safe.add(u.personId);
      for (const sid of u.spouseIds) safe.add(sid);
      for (const childUnitId of u.childrenUnitIds) {
        const childUnit = units.get(childUnitId);
        if (childUnit) {
          safe.add(childUnit.personId);
          for (const csid of childUnit.spouseIds) safe.add(csid);
        }
      }
      return safe;
    };

    const primary = persons[unit.personId];
    if (primary?.parentCollapsed) {
      const safePersons = buildUnitSafe(unit);
      for (const parentId of primary.parentIds) {
        floodHideAllConnections(parentId, safePersons);
      }
    }
    for (const sid of unit.spouseIds) {
      const spouse = persons[sid];
      if (spouse?.parentCollapsed) {
        const safePersons = buildUnitSafe(unit);
        for (const parentId of spouse.parentIds) {
          floodHideAllConnections(parentId, safePersons);
        }
      }
    }
  }

  // Downward collapse: hidden children's spouses and their entire family trees must also hide.
  // Safe barrier = collapsed parent + child person (prevents flood from looping back).
  for (const unit of units.values()) {
    if (!unit.collapsed) continue;

    const parentSafe = new Set<string>();
    parentSafe.add(unit.personId);
    for (const sid of unit.spouseIds) parentSafe.add(sid);

    for (const childUnitId of unit.childrenUnitIds) {
      const childUnit = units.get(childUnitId);
      if (!childUnit) continue;

      const childPersonId = childUnit.personId;
      const childPerson = persons[childPersonId];
      if (!childPerson) continue;

      const childSafe = new Set(parentSafe);
      childSafe.add(childPersonId);

      const allChildSpouseIds = new Set(childPerson.spouseIds);
      for (const csid of childUnit.spouseIds) allChildSpouseIds.add(csid);

      for (const spouseId of allChildSpouseIds) {
        if (parentSafe.has(spouseId)) continue;
        floodHideAllConnections(spouseId, childSafe);
      }
    }
  }

  const crossTreeLinks: CrossTreeLink[] = [];
  const secondaryRootIds = new Set<string>();
  const crossTreeParentUnits = new Set<string>();

  for (const [unitId, unit] of units) {
    const allPersonChildIds = new Set<string>();
    const primary = persons[unit.personId];
    if (primary) {
      for (const cid of primary.childrenIds) allPersonChildIds.add(cid);
    }
    for (const sid of unit.spouseIds) {
      const spouse = persons[sid];
      if (spouse) {
        for (const cid of spouse.childrenIds) allPersonChildIds.add(cid);
      }
    }

    if (allPersonChildIds.size === 0) continue;

    const ownedChildPersonIds = new Set<string>();
    for (const childUnitId of unit.childrenUnitIds) {
      const childUnit = units.get(childUnitId);
      if (childUnit) {
        ownedChildPersonIds.add(childUnit.personId);
        for (const csid of childUnit.spouseIds) ownedChildPersonIds.add(csid);
      }
    }

    let hasCrossChild = false;
    let minChildGen: number | null = null;
    for (const childId of allPersonChildIds) {
      if (ownedChildPersonIds.has(childId)) continue;
      const childUnitId = personToUnit.get(childId);
      if (childUnitId) {
        const childUnit = units.get(childUnitId);
        if (childUnit) {
          hasCrossChild = true;
          if (minChildGen === null || childUnit.generation < minChildGen) {
            minChildGen = childUnit.generation;
          }
          crossTreeLinks.push({ parentUnitId: unitId, childPersonId: childId });
        }
      }
    }

    if (hasCrossChild) {
      if (!childOwner.has(unitId) && unit.childrenUnitIds.length === 0 && minChildGen !== null) {
        unit.generation = minChildGen - 1;
        secondaryRootIds.add(unitId);
      }
      crossTreeParentUnits.add(unitId);
    }
  }

  for (const person of personList) {
    if (!personToUnit.has(person.id)) {
      const uid = getOrCreateUnit(person.id);
      const u = units.get(uid);
      if (u && !visited.has(uid)) {
        visited.add(uid);
        u.generation = person.generation;
        if (!rootUnitIds.includes(uid)) rootUnitIds.push(uid);
      }
    }
  }

  const childUnitSet = new Set<string>();
  for (const unit of units.values()) {
    for (const cid of unit.childrenUnitIds) {
      childUnitSet.add(cid);
    }
  }
  const trueRootIds = rootUnitIds.filter((rid) => !childUnitSet.has(rid));
  const primaryRoots = trueRootIds.filter((rid) => !secondaryRootIds.has(rid));
  const secondaryRoots = trueRootIds.filter((rid) => secondaryRootIds.has(rid));

  let genOffset = 0;
  for (const unit of units.values()) {
    if (visited.has(unit.id) && unit.generation < genOffset) {
      genOffset = unit.generation;
    }
  }
  if (genOffset < 0) {
    for (const unit of units.values()) {
      if (visited.has(unit.id)) {
        unit.generation -= genOffset;
      }
    }
  }

  const positions = new Map<string, { x: number; y: number }>();

  function collectEffectiveRoots(uid: string, result: string[]) {
    if (hiddenUnits.has(uid)) {
      const u = units.get(uid);
      if (u) {
        for (const childId of u.childrenUnitIds) {
          collectEffectiveRoots(childId, result);
        }
      }
      return;
    }
    result.push(uid);
  }

  function layoutBottomUp(uid: string, leftEdge: number): { center: number; right: number } {
    const u = units.get(uid);
    if (!u) return { center: leftEdge, right: leftEdge + CARD_WIDTH };

    const selfW = unitWidth(u);

    if (u.collapsed || u.childrenUnitIds.length === 0) {
      const x = leftEdge;
      positions.set(uid, { x, y: u.generation * (CARD_HEIGHT + V_GAP) });
      return { center: x + selfW / 2, right: leftEdge + selfW };
    }

    const visibleChildren = u.childrenUnitIds.filter((cid) => !hiddenUnits.has(cid));

    if (visibleChildren.length === 0) {
      const x = leftEdge;
      positions.set(uid, { x, y: u.generation * (CARD_HEIGHT + V_GAP) });
      return { center: x + selfW / 2, right: leftEdge + selfW };
    }

    let cursor = leftEdge;
    const childCenters: number[] = [];
    let maxRight = leftEdge;

    for (let i = 0; i < visibleChildren.length; i++) {
      if (i > 0) cursor += SIBLING_GAP;
      const res = layoutBottomUp(visibleChildren[i], cursor);
      childCenters.push(res.center);
      cursor = res.right;
      maxRight = res.right;
    }

    const firstChildCenter = childCenters[0];
    const lastChildCenter = childCenters[childCenters.length - 1];
    const parentCenter = (firstChildCenter + lastChildCenter) / 2;

    let parentX = parentCenter - selfW / 2;
    if (parentX < leftEdge) {
      const shift = leftEdge - parentX;
      parentX = leftEdge;
      shiftSubtree(visibleChildren, shift);
      maxRight += shift;
    }

    const rightEdge = Math.max(maxRight, parentX + selfW);

    positions.set(uid, { x: parentX, y: u.generation * (CARD_HEIGHT + V_GAP) });

    return { center: parentX + selfW / 2, right: rightEdge };
  }

  function shiftSubtree(unitIds: string[], dx: number) {
    for (const uid of unitIds) {
      const pos = positions.get(uid);
      if (pos) {
        pos.x += dx;
      }
      const u = units.get(uid);
      if (u && !u.collapsed) {
        shiftSubtree(u.childrenUnitIds, dx);
      }
    }
  }

  let cursor = 0;
  const effectiveRoots: string[] = [];
  for (const rootId of primaryRoots) {
    collectEffectiveRoots(rootId, effectiveRoots);
  }

  const rootManualOrder = siblingOrder?.['__roots__'];
  if (rootManualOrder) {
    effectiveRoots.sort((a, b) => {
      const ua = units.get(a);
      const ub = units.get(b);
      const personA = ua?.personId ?? a;
      const personB = ub?.personId ?? b;
      const idxA = rootManualOrder.indexOf(personA);
      const idxB = rootManualOrder.indexOf(personB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });
  }

  for (const rootId of effectiveRoots) {
    const res = layoutBottomUp(rootId, cursor);
    cursor = res.right + SIBLING_GAP * 2;
  }

  const laidOutUnits = new Set<string>();
  for (const [uid] of positions) {
    laidOutUnits.add(uid);
  }

  function countVisibleNodes(uid: string): number {
    if (hiddenUnits.has(uid)) return 0;
    const u = units.get(uid);
    if (!u || !positions.has(uid)) return 0;
    let count = 1 + u.spouseIds.length;
    if (!u.collapsed) {
      for (const cid of u.childrenUnitIds) {
        count += countVisibleNodes(cid);
      }
    }
    return count;
  }

  function getSubtreeXRange(uid: string): { minX: number; maxX: number } | null {
    if (hiddenUnits.has(uid)) return null;
    const pos = positions.get(uid);
    const u = units.get(uid);
    if (!pos || !u) return null;
    const w = unitWidth(u);
    let minX = pos.x;
    let maxX = pos.x + w;
    if (!u.collapsed) {
      for (const cid of u.childrenUnitIds) {
        const childRange = getSubtreeXRange(cid);
        if (childRange) {
          minX = Math.min(minX, childRange.minX);
          maxX = Math.max(maxX, childRange.maxX);
        }
      }
    }
    return { minX, maxX };
  }

  let gravityCenterX = cursor / 2;
  let maxNodeCount = 0;
  for (const rootId of effectiveRoots) {
    const count = countVisibleNodes(rootId);
    if (count > maxNodeCount) {
      maxNodeCount = count;
      const range = getSubtreeXRange(rootId);
      if (range) {
        gravityCenterX = (range.minX + range.maxX) / 2;
      }
    }
  }

  const visibleCrossTreeLinks: CrossTreeLink[] = [];

  interface SecondaryPlacement {
    rootId: string;
    targetX: number;
    selfW: number;
  }
  const placements: SecondaryPlacement[] = [];

  for (const rootId of secondaryRoots) {
    const u = units.get(rootId);
    if (!u) continue;
    if (hiddenUnits.has(rootId)) continue;

    let hasVisibleChild = false;
    let childXSum = 0;
    let childCount = 0;
    for (const link of crossTreeLinks) {
      if (link.parentUnitId !== rootId) continue;
      const childUnitId = personToUnit.get(link.childPersonId);
      if (childUnitId && laidOutUnits.has(childUnitId)) {
        hasVisibleChild = true;
        const childPos = positions.get(childUnitId);
        if (childPos) {
          const childUnit = units.get(childUnitId);
          const childW = childUnit ? unitWidth(childUnit) : CARD_WIDTH;
          childXSum += childPos.x + childW / 2;
          childCount++;
        }
        if (!u.collapsed) {
          visibleCrossTreeLinks.push(link);
        }
      }
    }

    if (hasVisibleChild) {
      const selfW = unitWidth(u);
      const childAvgX = childCount > 0 ? childXSum / childCount : gravityCenterX;
      const targetX = childAvgX < gravityCenterX
        ? childAvgX - selfW - SIBLING_GAP * 2
        : childAvgX + SIBLING_GAP * 2;
      placements.push({ rootId, targetX, selfW });
    }
  }

  placements.sort((a, b) => a.targetX - b.targetX);

  for (const pl of placements) {
    const u = units.get(pl.rootId)!;
    const genY = u.generation * (CARD_HEIGHT + V_GAP);
    let x = pl.targetX;

    const sameRowOccupied: { left: number; right: number }[] = [];
    for (const [uid] of positions) {
      const pu = units.get(uid);
      if (!pu) continue;
      const pos = positions.get(uid)!;
      if (Math.abs(pos.y - genY) < 1) {
        sameRowOccupied.push({ left: pos.x, right: pos.x + unitWidth(pu) });
      }
    }
    sameRowOccupied.sort((a, b) => a.left - b.left);

    let hasOverlap = true;
    let attempts = 0;
    while (hasOverlap && attempts < 50) {
      hasOverlap = false;
      for (const occ of sameRowOccupied) {
        if (x < occ.right + SIBLING_GAP && x + pl.selfW > occ.left - SIBLING_GAP) {
          hasOverlap = true;
          const shiftLeft = occ.left - SIBLING_GAP - pl.selfW;
          const shiftRight = occ.right + SIBLING_GAP;
          if (Math.abs(shiftLeft - pl.targetX) <= Math.abs(shiftRight - pl.targetX)) {
            x = shiftLeft;
          } else {
            x = shiftRight;
          }
          break;
        }
      }
      attempts++;
    }

    positions.set(pl.rootId, { x, y: genY });
  }

  for (const link of crossTreeLinks) {
    if (secondaryRootIds.has(link.parentUnitId)) continue;
    const parentUnit = units.get(link.parentUnitId);
    if (!parentUnit || parentUnit.collapsed) continue;
    if (hiddenUnits.has(link.parentUnitId)) continue;
    if (!laidOutUnits.has(link.parentUnitId)) continue;

    const childUnitId = personToUnit.get(link.childPersonId);
    if (childUnitId && laidOutUnits.has(childUnitId)) {
      visibleCrossTreeLinks.push(link);
    }
  }

  // 若存在两个家系通过婚姻合并（同一家庭单位的两位成员都有各自父母家庭），
  // 使用分层重心布局，让合并的夫妻单元位于两侧家系中间，而不是挂在单侧。
  const refineMergedFamilies = () => {
    const laidOut = [...positions.keys()];
    const laidSet = new Set(laidOut);
    const parentsOf = new Map<string, string[]>();
    const childrenOf = new Map<string, string[]>();
    for (const uid of laidOut) {
      parentsOf.set(uid, []);
      childrenOf.set(uid, []);
    }
    for (const uid of laidOut) {
      const unit = units.get(uid);
      if (!unit) continue;
      const parents = new Set<string>();
      const children = new Set<string>();
      for (const pid of [unit.personId, ...unit.spouseIds]) {
        const p = persons[pid];
        if (!p) continue;
        for (const parId of p.parentIds) {
          const pu = personToUnit.get(parId);
          if (pu && pu !== uid && laidSet.has(pu)) parents.add(pu);
        }
        for (const cid of p.childrenIds) {
          const cu = personToUnit.get(cid);
          if (cu && cu !== uid && laidSet.has(cu)) children.add(cu);
        }
      }
      parentsOf.set(uid, [...parents]);
      childrenOf.set(uid, [...children]);
    }
    const hasMerge = laidOut.some((uid) => (parentsOf.get(uid)?.length ?? 0) > 1);
    if (!hasMerge) return;

    const rowMap = new Map<number, string[]>();
    for (const uid of laidOut) {
      const pos = positions.get(uid)!;
      if (!rowMap.has(pos.y)) rowMap.set(pos.y, []);
      rowMap.get(pos.y)!.push(uid);
    }
    const rows = [...rowMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([y, ids]) => ({
        y,
        ids: ids.sort((a, b) => positions.get(a)!.x - positions.get(b)!.x),
      }));
    const rowByUnit = new Map<string, number>();
    rows.forEach((row, idx) => row.ids.forEach((uid) => rowByUnit.set(uid, idx)));

    const centerOf = (uid: string) => {
      const pos = positions.get(uid)!;
      const u = units.get(uid)!;
      return pos.x + unitWidth(u) / 2;
    };
    const packRow = (ids: string[]) => {
      let cursor = 0;
      for (const uid of ids) {
        const u = units.get(uid)!;
        positions.set(uid, { x: cursor, y: positions.get(uid)!.y });
        cursor += unitWidth(u) + SIBLING_GAP;
      }
    };

    for (const row of rows) packRow(row.ids);

    for (let iter = 0; iter < 8; iter++) {
      for (let ri = 0; ri < rows.length; ri++) {
        const row = rows[ri];
        const prevOrder = new Map(row.ids.map((uid, idx) => [uid, idx]));
        const keys = new Map<string, number>();
        for (const uid of row.ids) {
          const parents = (parentsOf.get(uid) || []).filter(
            (p) => (rowByUnit.get(p) ?? ri) < ri,
          );
          keys.set(
            uid,
            parents.length > 0
              ? parents.reduce((s, p) => s + centerOf(p), 0) / parents.length
              : centerOf(uid),
          );
        }
        row.ids.sort((a, b) => {
          const diff = keys.get(a)! - keys.get(b)!;
          if (Math.abs(diff) > 0.01) return diff;
          return (prevOrder.get(a) ?? 0) - (prevOrder.get(b) ?? 0);
        });
        packRow(row.ids);
      }
    }

    // 在保持每行顺序与最小间距的前提下，让每个单元尽量靠近父母/子女的中心
    for (let iter = 0; iter < 25; iter++) {
      for (const row of rows) {
        const ids = row.ids;
        const n = ids.length;
        if (n === 0) continue;
        const offsets: number[] = [];
        let offset = 0;
        for (let i = 0; i < n; i++) {
          if (i > 0) {
            const prevU = units.get(ids[i - 1])!;
            offset += unitWidth(prevU) + SIBLING_GAP;
          }
          offsets.push(offset);
        }
        const desired = ids.map((uid) => {
          const neighbors = [
            ...(parentsOf.get(uid) || []),
            ...(childrenOf.get(uid) || []),
          ];
          if (neighbors.length === 0) return positions.get(uid)!.x;
          const avgCenter =
            neighbors.reduce((s, nid) => s + centerOf(nid), 0) / neighbors.length;
          return avgCenter - unitWidth(units.get(uid)!) / 2;
        });
        const shifted = desired.map((x, i) => x - offsets[i]);
        // isotonic regression (非递减) 保持顺序且最小间距
        const blocks: { sum: number; count: number }[] = [];
        for (const v of shifted) {
          let block = { sum: v, count: 1 };
          while (
            blocks.length > 0 &&
            blocks[blocks.length - 1].sum / blocks[blocks.length - 1].count >
              block.sum / block.count
          ) {
            const prev = blocks.pop()!;
            block = {
              sum: prev.sum + block.sum,
              count: prev.count + block.count,
            };
          }
          blocks.push(block);
        }
        const fitted: number[] = [];
        for (const b of blocks) {
          const val = b.sum / b.count;
          for (let k = 0; k < b.count; k++) fitted.push(val);
        }
        for (let i = 0; i < n; i++) {
          const uid = ids[i];
          positions.set(uid, {
            x: fitted[i] + offsets[i],
            y: positions.get(uid)!.y,
          });
        }
      }
    }

    let minX = Infinity;
    for (const pos of positions.values()) {
      if (pos.x < minX) minX = pos.x;
    }
    if (Number.isFinite(minX) && minX !== 0) {
      for (const pos of positions.values()) pos.x -= minX;
    }
  };

  refineMergedFamilies();

  // 图谱（DAG）布局的「距离」优化：
  // dagre 只保证不重叠与减少交叉，同代内的先后顺序有时会把同父母的兄弟姐妹排得很远。
  // 这里在 dagre 结果上做后处理，目标是让「总距离」最小：
  //   总距离 = Σ(亲子关系权重 × |子女中心 - 父母中心|)
  //          + Σ(同胞连边权重 × |兄弟姐妹中心之差|)
  // 先按邻居重心重排同代次序（交叉扫描），再用保序回归（isotonic）把每个单元
  // 拉到尽量贴近亲属的位置；最后用局部交换（2-opt，含简单相邻交换）直接验证
  // 每一次交换是否能降低总距离，能降就保留。
  const DAG_NODESEP = 46;
  const SIBLING_WEIGHT = 2;
  const refineDagCrossAxis = () => {
    const laidOut = [...positions.keys()];
    if (laidOut.length === 0) return;
    const laidSet = new Set(laidOut);

    // 1) 带权关系边：亲子边（每个父/母关系 +1）+ 同胞连边（同父母子女按当前顺序成链，权重 2）
    const edgeWeights = new Map<string, number>();
    const addEdge = (a: string, b: string, w: number) => {
      if (!a || !b || a === b || !laidSet.has(a) || !laidSet.has(b)) return;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      edgeWeights.set(key, (edgeWeights.get(key) || 0) + w);
    };
    const childrenByParent = new Map<string, Set<string>>();
    for (const uid of laidOut) {
      const unit = units.get(uid);
      if (!unit) continue;
      for (const pid of [unit.personId, ...unit.spouseIds]) {
        const p = persons[pid];
        if (!p) continue;
        for (const parId of p.parentIds) {
          const pu = personToUnit.get(parId);
          if (!pu || pu === uid || !laidSet.has(pu)) continue;
          addEdge(pu, uid, 1);
          if (!childrenByParent.has(pu)) childrenByParent.set(pu, new Set());
          childrenByParent.get(pu)!.add(uid);
        }
      }
    }
    for (const childSet of childrenByParent.values()) {
      const ordered = [...childSet].sort((a, b) => {
        const diff = positions.get(a)!.x - positions.get(b)!.x;
        if (Math.abs(diff) > 1e-6) return diff;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      for (let i = 0; i < ordered.length - 1; i++) {
        addEdge(ordered[i], ordered[i + 1], SIBLING_WEIGHT);
      }
    }

    const edgeList: { a: string; b: string; w: number }[] = [];
    const neighborsOf = new Map<string, { id: string; w: number }[]>();
    for (const uid of laidOut) neighborsOf.set(uid, []);
    for (const [key, w] of edgeWeights) {
      const [a, b] = key.split('|');
      edgeList.push({ a, b, w });
      neighborsOf.get(a)!.push({ id: b, w });
      neighborsOf.get(b)!.push({ id: a, w });
    }

    // 2) 按 dagre 已给的世代（y）分行，行内按当前 x 排序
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

    // 3) 给定每行次序，用保序回归求最小总距离下的坐标（保持次序与最小间距）
    const computePositions = (orders: string[][], iters: number) => {
      const x = new Map<string, number>();
      for (let ri = 0; ri < rows.length; ri++) {
        let cursor = 0;
        for (const uid of orders[ri]) {
          x.set(uid, cursor);
          cursor += unitWidth(units.get(uid)!) + DAG_NODESEP;
        }
      }
      const center = (uid: string) =>
        x.get(uid)! + unitWidth(units.get(uid)!) / 2;
      for (let it = 0; it < iters; it++) {
        for (let ri = 0; ri < rows.length; ri++) {
          const ids = orders[ri];
          const n = ids.length;
          if (n === 0) continue;
          const offsets: number[] = [];
          let offset = 0;
          for (let i = 0; i < n; i++) {
            if (i > 0) offset += unitWidth(units.get(ids[i - 1])!) + DAG_NODESEP;
            offsets.push(offset);
          }
          const desired = ids.map((uid) => {
            const nbrs = neighborsOf.get(uid)!;
            if (nbrs.length === 0) return x.get(uid)!;
            let tw = 0;
            let sum = 0;
            for (const nb of nbrs) {
              tw += nb.w;
              sum += center(nb.id) * nb.w;
            }
            return sum / tw - unitWidth(units.get(uid)!) / 2;
          });
          const shifted = desired.map((v, i) => v - offsets[i]);
          const blocks: { sum: number; count: number }[] = [];
          for (const v of shifted) {
            let block = { sum: v, count: 1 };
            while (
              blocks.length > 0 &&
              blocks[blocks.length - 1].sum / blocks[blocks.length - 1].count >
                block.sum / block.count
            ) {
              const prev = blocks.pop()!;
              block = {
                sum: prev.sum + block.sum,
                count: prev.count + block.count,
              };
            }
            blocks.push(block);
          }
          let cursor = 0;
          for (const b of blocks) {
            const val = b.sum / b.count;
            for (let k = 0; k < b.count; k++) {
              const i = cursor + k;
              x.set(ids[i], val + offsets[i]);
            }
            cursor += b.count;
          }
        }
      }
      let obj = 0;
      for (const e of edgeList) {
        obj += e.w * Math.abs(center(e.a) - center(e.b));
      }
      return { obj, x };
    };

    // 4) 交叉扫描：按加权邻居重心重排每行次序
    const approx = new Map<string, number>();
    for (const uid of laidOut) approx.set(uid, positions.get(uid)!.x);
    for (let iter = 0; iter < 12; iter++) {
      const rowIdxOrder =
        iter % 2 === 0
          ? rows.map((_, i) => i)
          : rows.map((_, i) => rows.length - 1 - i);
      for (const ri of rowIdxOrder) {
        const ids = rowIds[ri];
        const prevOrder = new Map(ids.map((uid, i) => [uid, i]));
        const keys = new Map<string, number>();
        for (const uid of ids) {
          const nbrs = neighborsOf.get(uid)!.filter(
            (nb) => rowOfUnit.get(nb.id) !== rowOfUnit.get(uid),
          );
          if (nbrs.length === 0) {
            keys.set(uid, approx.get(uid)!);
          } else {
            let tw = 0;
            let sum = 0;
            for (const nb of nbrs) {
              tw += nb.w;
              sum += (approx.get(nb.id)! + unitWidth(units.get(nb.id)!) / 2) * nb.w;
            }
            keys.set(uid, sum / tw);
          }
        }
        ids.sort((a, b) => {
          const diff = keys.get(a)! - keys.get(b)!;
          if (Math.abs(diff) > 0.01) return diff;
          return (prevOrder.get(a) ?? 0) - (prevOrder.get(b) ?? 0);
        });
        let cursor = 0;
        for (const uid of ids) {
          approx.set(uid, cursor);
          cursor += unitWidth(units.get(uid)!) + DAG_NODESEP;
        }
      }
    }

    // 5) 局部交换优化：直接比较交换前后的总距离，能降就保留
    let best = computePositions(rowIds, 30);
    let budget = 5000;
    for (let round = 0; round < 8 && budget > 0; round++) {
      let improved = false;
      for (let ri = 0; ri < rowIds.length && budget > 0; ri++) {
        const n = rowIds[ri].length;
        if (n < 2) continue;
        const maxSpan = n <= 20 ? n : 6;
        for (let i = 0; i < n && budget > 0; i++) {
          for (let j = i + 1; j < Math.min(n, i + maxSpan) && budget > 0; j++) {
            budget--;
            const ids = rowIds[ri];
            const tmp = ids[i];
            ids[i] = ids[j];
            ids[j] = tmp;
            const res = computePositions(rowIds, 20);
            if (res.obj < best.obj - 0.5) {
              best = res;
              improved = true;
            } else {
              ids[j] = ids[i];
              ids[i] = tmp;
            }
          }
        }
      }
      if (!improved) break;
    }
    best = computePositions(rowIds, 40);

    for (let ri = 0; ri < rows.length; ri++) {
      for (const uid of rowIds[ri]) {
        positions.set(uid, { x: best.x.get(uid)!, y: positions.get(uid)!.y });
      }
    }
    let minX = Infinity;
    for (const pos of positions.values()) {
      if (pos.x < minX) minX = pos.x;
    }
    if (Number.isFinite(minX) && minX !== 0) {
      for (const pos of positions.values()) pos.x -= minX;
    }
  };

  // 环形布局：按代次分同心圆环，把每个家庭单元均匀分布在圆周上，避免层级横向拥挤
  const applyRingLayout = () => {
    const laidOut = [...positions.keys()];
    if (laidOut.length === 0) return;
    const laidSet = new Set(laidOut);
    const oldX = new Map<string, number>();
    for (const uid of laidOut) oldX.set(uid, positions.get(uid)!.x);

    const parentsOf = new Map<string, string[]>();
    const neighbors = new Map<string, Set<string>>();
    for (const uid of laidOut) {
      parentsOf.set(uid, []);
      neighbors.set(uid, new Set());
    }
    for (const uid of laidOut) {
      const unit = units.get(uid);
      if (!unit) continue;
      const parentSet = new Set<string>();
      for (const pid of [unit.personId, ...unit.spouseIds]) {
        const p = persons[pid];
        if (!p) continue;
        for (const parId of p.parentIds) {
          const pu = personToUnit.get(parId);
          if (pu && pu !== uid && laidSet.has(pu)) parentSet.add(pu);
        }
      }
      const childSet = new Set<string>();
      for (const pid of [unit.personId, ...unit.spouseIds]) {
        const p = persons[pid];
        if (!p) continue;
        for (const cid of p.childrenIds) {
          const cu = personToUnit.get(cid);
          if (cu && cu !== uid && laidSet.has(cu)) childSet.add(cu);
        }
      }
      parentsOf.set(uid, [...parentSet]);
      for (const p of parentSet) {
        neighbors.get(uid)!.add(p);
        neighbors.get(p)?.add(uid);
      }
      for (const c of childSet) {
        neighbors.get(uid)!.add(c);
        neighbors.get(c)?.add(uid);
      }
    }

    // 连通分量
    const visitedComp = new Set<string>();
    const components: string[][] = [];
    for (const uid of laidOut) {
      if (visitedComp.has(uid)) continue;
      const comp: string[] = [];
      const queue = [uid];
      visitedComp.add(uid);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        for (const nb of neighbors.get(cur) || []) {
          if (!visitedComp.has(nb)) {
            visitedComp.add(nb);
            queue.push(nb);
          }
        }
      }
      components.push(comp);
    }

    const START_ANGLE = -Math.PI / 2;
    const RING_STEP = 190;
    const TWO_PI = Math.PI * 2;
    const normAngle = (a: number) => ((a - START_ANGLE) % TWO_PI + TWO_PI) % TWO_PI;

    const compInfo: { ids: string[]; minX: number; maxX: number }[] = [];
    for (const comp of components) {
      const gens = [...new Set(comp.map((uid) => units.get(uid)!.generation))].sort(
        (a, b) => a - b,
      );
      const levelIndex = new Map(gens.map((g, i) => [g, i]));
      const groups = new Map<number, string[]>();
      for (const uid of comp) {
        const li = levelIndex.get(units.get(uid)!.generation) ?? 0;
        if (!groups.has(li)) groups.set(li, []);
        groups.get(li)!.push(uid);
      }
      for (const ids of groups.values()) {
        ids.sort((a, b) => (oldX.get(a) ?? 0) - (oldX.get(b) ?? 0));
      }

      const angleOf = new Map<string, number>();
      const neededRadius = (ids: string[]) => {
        let total = 0;
        for (const uid of ids) {
          total += Math.max(unitWidth(units.get(uid)!), 120) + SIBLING_GAP;
        }
        return (total / TWO_PI) * 1.18;
      };

      let prevR = 0;
      const level0 = groups.get(0) || [];
      if (level0.length === 1) {
        const uid = level0[0];
        const u = units.get(uid)!;
        positions.set(uid, { x: -unitWidth(u) / 2, y: -CARD_HEIGHT / 2 });
        angleOf.set(uid, START_ANGLE);
        prevR = 0;
      } else if (level0.length > 1) {
        const n = level0.length;
        const R = Math.max(neededRadius(level0), 90);
        level0.forEach((uid, i) => {
          const angle = START_ANGLE + (i * TWO_PI) / n;
          const u = units.get(uid)!;
          angleOf.set(uid, angle);
          positions.set(uid, {
            x: R * Math.cos(angle) - unitWidth(u) / 2,
            y: R * Math.sin(angle) - CARD_HEIGHT / 2,
          });
        });
        prevR = R;
      }

      const maxLevel = Math.max(...groups.keys());
      for (let li = 1; li <= maxLevel; li++) {
        const ids = groups.get(li) || [];
        if (ids.length === 0) continue;
        const pref = new Map<string, number>();
        const hasParentAngle = new Set<string>();
        for (const uid of ids) {
          const parents = parentsOf.get(uid) || [];
          let sx = 0;
          let sy = 0;
          let count = 0;
          for (const p of parents) {
            const a = angleOf.get(p);
            if (a === undefined) continue;
            sx += Math.cos(a);
            sy += Math.sin(a);
            count++;
          }
          if (count > 0 && Math.hypot(sx, sy) > 1e-4) {
            pref.set(uid, Math.atan2(sy, sx));
            hasParentAngle.add(uid);
          } else if (count > 0) {
            pref.set(uid, START_ANGLE);
            hasParentAngle.add(uid);
          } else {
            pref.set(uid, START_ANGLE);
          }
        }
        ids.sort((a, b) => {
          const diff = normAngle(pref.get(a)!) - normAngle(pref.get(b)!);
          if (Math.abs(diff) > 0.001) return diff;
          return (oldX.get(a) ?? 0) - (oldX.get(b) ?? 0);
        });

        const n = ids.length;
        const step = TWO_PI / n;
        let offset = 0;
        let psx = 0;
        let psy = 0;
        let pcount = 0;
        for (const uid of ids) {
          if (!hasParentAngle.has(uid)) continue;
          const a = pref.get(uid)!;
          psx += Math.cos(a);
          psy += Math.sin(a);
          pcount++;
        }
        if (pcount > 0 && Math.hypot(psx, psy) > 1e-4) {
          const meanAngle = Math.atan2(psy, psx);
          offset = meanAngle - START_ANGLE - ((n - 1) * step) / 2;
        }

        const R = Math.max(prevR + RING_STEP, neededRadius(ids));
        ids.forEach((uid, i) => {
          const angle = START_ANGLE + offset + i * step;
          const u = units.get(uid)!;
          angleOf.set(uid, angle);
          positions.set(uid, {
            x: R * Math.cos(angle) - unitWidth(u) / 2,
            y: R * Math.sin(angle) - CARD_HEIGHT / 2,
          });
        });
        prevR = R;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      for (const uid of comp) {
        const pos = positions.get(uid)!;
        const u = units.get(uid)!;
        if (pos.x < minX) minX = pos.x;
        if (pos.x + unitWidth(u) > maxX) maxX = pos.x + unitWidth(u);
      }
      compInfo.push({ ids: comp, minX, maxX });
    }

    let cursor = 0;
    const COMPONENT_GAP = 180;
    for (const info of compInfo) {
      const shift = cursor - info.minX;
      for (const uid of info.ids) {
        const pos = positions.get(uid)!;
        positions.set(uid, { x: pos.x + shift, y: pos.y });
      }
      cursor += info.maxX - info.minX + COMPONENT_GAP;
    }
  };

  // 类似 Cytoscape 的有向无环图布局（dagre）：家庭单元作为节点，父母到子女作为有向边
  const applyDagLayout = () => {
    const laidOut = [...positions.keys()];
    if (laidOut.length === 0) return;
    const laidSet = new Set(laidOut);
    const g = new dagre.graphlib.Graph();
    g.setGraph({
      rankdir: 'TB',
      nodesep: DAG_NODESEP,
      ranksep: 128,
      marginx: 20,
      marginy: 20,
      ranker: 'network-simplex',
    });
    g.setDefaultEdgeLabel(() => ({}));

    const sizeOf = new Map<string, { w: number; h: number }>();
    for (const uid of laidOut) {
      const unit = units.get(uid);
      if (!unit) continue;
      const w = unitWidth(unit);
      sizeOf.set(uid, { w, h: CARD_HEIGHT });
      g.setNode(uid, { width: w, height: CARD_HEIGHT });
    }

    const edgeSet = new Set<string>();
    const addEdge = (parentUnitId: string, childUnitId: string) => {
      if (parentUnitId === childUnitId) return;
      if (!laidSet.has(parentUnitId) || !laidSet.has(childUnitId)) return;
      const key = `${parentUnitId}->${childUnitId}`;
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      g.setEdge(parentUnitId, childUnitId, { weight: 1, minlen: 1 });
    };

    for (const uid of laidOut) {
      const unit = units.get(uid);
      if (!unit) continue;
      for (const pid of [unit.personId, ...unit.spouseIds]) {
        const p = persons[pid];
        if (!p) continue;
        for (const cid of p.childrenIds) {
          const cu = personToUnit.get(cid);
          if (cu) addEdge(uid, cu);
        }
        for (const parId of p.parentIds) {
          const pu = personToUnit.get(parId);
          if (pu) addEdge(pu, uid);
        }
      }
    }

    try {
      dagre.layout(g);
    } catch {
      return;
    }
    for (const uid of laidOut) {
      const node = g.node(uid);
      const size = sizeOf.get(uid);
      if (!node || !size) continue;
      positions.set(uid, {
        x: node.x - size.w / 2,
        y: node.y - size.h / 2,
      });
    }

    // 先用旧的「距离+同胞」优化得到一个较整齐的起始排列，再用综合优化（长度+交叉+夫妻交换）进一步收敛
    refineDagCrossAxis();
    const optCards = optimizeDagCards({
      units,
      positions,
      persons,
      personToUnit,
      unitWidth,
      cardWidth: CARD_WIDTH,
      coupleGap: COUPLE_GAP,
      nodesep: DAG_NODESEP,
      orderFn: (unit) =>
        computeUnitPersonOrder(unit.personId, unit.spouseIds, persons, spouseOrder),
    });
    if (optCards) optimizedDagCards = optCards;

    let minX = Infinity;
    let minY = Infinity;
    for (const pos of positions.values()) {
      if (pos.x < minX) minX = pos.x;
      if (pos.y < minY) minY = pos.y;
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      for (const uid of laidOut) {
        const pos = positions.get(uid)!;
        positions.set(uid, { x: pos.x - minX, y: pos.y - minY });
      }
    }
  };

  if (layoutMode === 'ring') {
    applyRingLayout();
  } else if (layoutMode === 'dag') {
    applyDagLayout();
  }

  // 横向布局：把逻辑坐标 (x=同辈轴, y=世代轴) 转置为物理坐标 (x=世代轴, y=同辈轴)
  if (orientation === 'LR') {
    for (const [uid, pos] of positions) {
      positions.set(uid, { x: pos.y, y: pos.x });
    }
  }

  const cardOrders = new Map<string, string[]>();
  for (const unit of units.values()) {
    if (!visited.has(unit.id)) continue;
    const custom = optimizedDagCards?.get(unit.id);
    if (custom && custom.length) {
      cardOrders.set(unit.id, custom);
    } else {
      cardOrders.set(
        unit.id,
        computeUnitPersonOrder(unit.personId, unit.spouseIds, persons, spouseOrder),
      );
    }
  }

  let minGen = Infinity;
  let maxGen = -Infinity;
  for (const unit of units.values()) {
    if (visited.has(unit.id)) {
      minGen = Math.min(minGen, unit.generation);
      maxGen = Math.max(maxGen, unit.generation);
    }
  }
  if (minGen === Infinity) { minGen = 0; maxGen = 0; }

  return { units, positions, personToUnit, rootUnitIds: [...primaryRoots, ...secondaryRoots], effectiveRootIds: effectiveRoots, crossTreeLinks: visibleCrossTreeLinks, crossTreeParentUnits, minGen, maxGen, cardOrders };
}
