import type { Person } from '../types';
import { isEnglish } from '../i18n';
import dagre from '@dagrejs/dagre';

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
}

const CARD_WIDTH_ZH = 64;
const CARD_HEIGHT_ZH = 100;
const CARD_WIDTH_EN = 100;
const CARD_HEIGHT_EN = 72;
const SIBLING_GAP = 30;
const COUPLE_GAP = 10;
const V_GAP = 50;

export function getCardSize(): { width: number; height: number } {
  if (isEnglish()) return { width: CARD_WIDTH_EN, height: CARD_HEIGHT_EN };
  return { width: CARD_WIDTH_ZH, height: CARD_HEIGHT_ZH };
}

export function getLayoutConstants() {
  const { width: CARD_WIDTH, height: CARD_HEIGHT } = getCardSize();
  return { CARD_WIDTH, CARD_HEIGHT, H_GAP: SIBLING_GAP, V_GAP, COUPLE_GAP };
}

function unitWidth(unit: FamilyUnit): number {
  const { width: CARD_WIDTH } = getCardSize();
  const totalPersons = 1 + unit.spouseIds.length;
  return CARD_WIDTH * totalPersons + COUPLE_GAP * (totalPersons - 1);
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
): LayoutResult {
  const { width: CARD_WIDTH, height: CARD_HEIGHT } = getCardSize();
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
    return { units: new Map(), positions: new Map(), personToUnit: new Map(), rootUnitIds: [], effectiveRootIds: [], crossTreeLinks: [], crossTreeParentUnits: new Set(), minGen: 0, maxGen: 0 };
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
      nodesep: 46,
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

  let minGen = Infinity;
  let maxGen = -Infinity;
  for (const unit of units.values()) {
    if (visited.has(unit.id)) {
      minGen = Math.min(minGen, unit.generation);
      maxGen = Math.max(maxGen, unit.generation);
    }
  }
  if (minGen === Infinity) { minGen = 0; maxGen = 0; }

  return { units, positions, personToUnit, rootUnitIds: [...primaryRoots, ...secondaryRoots], effectiveRootIds: effectiveRoots, crossTreeLinks: visibleCrossTreeLinks, crossTreeParentUnits, minGen, maxGen };
}
