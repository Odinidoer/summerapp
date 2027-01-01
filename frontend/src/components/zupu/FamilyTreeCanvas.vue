<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import {
  computeLayout,
  computeUnitPersonOrder,
  getLayoutConstants,
} from '../../zupu/layout/engine'
import PersonCard from './PersonCard.vue'
import AddPersonDialog from './AddPersonDialog.vue'
import FamilyIntroModal from './FamilyIntroModal.vue'
import {
  getKinshipLabel,
} from '../../zupu/utils/relationshipChain'
import {
  zupu,
  canEditZupu,
  setSiblingOrder,
  setGeneration,
  setSelectedIds,
  clearSelection,
  removePersons,
  movePersonsToParent,
  setMoveTargetMode,
  setFamilyIntroPersonId,
} from '../../store/zupu'

const ROOTS_KEY = '__roots__'
const { CARD_WIDTH, CARD_HEIGHT, COUPLE_GAP, V_GAP } = getLayoutConstants()

const svgRef = ref(null)
const addingForPersonId = ref(null)

const pan = ref({ x: 0, y: 0 })
const zoom = ref(1)
const isPanning = ref(false)
const panStart = { x: 0, y: 0, panX: 0, panY: 0 }

let dragState = null
const dragRender = ref(null)
let pinchState = null
const touchPanStart = { x: 0, y: 0, panX: 0, panY: 0 }
let isTouchPanning = false

const rubberBand = ref(null)
const rubberBandStart = ref(null)
const selectedIdsSet = computed(() => new Set(zupu.selectedIds))

const prevPositions = new Map()
let skipAnchor = false
let initialCenterDone = false
let resizeObserver = null
let lastViewportSize = null

const layout = computed(() =>
  computeLayout(zupu.persons, zupu.siblingOrder, zupu.layoutMode),
)

const pathSet = computed(() => new Set(zupu.relationPath ?? []))
const pathEndSet = computed(() => new Set(zupu.relationPickedIds ?? []))

const relationTargetId = computed(() =>
  zupu.relationMode && zupu.relationPickedIds.length === 1
    ? zupu.relationPickedIds[0]
    : null,
)

const relationLabels = computed(() => {
  const map = {}
  const targetId = relationTargetId.value
  if (!targetId) return map
  for (const id of Object.keys(zupu.persons)) {
    if (!zupu.persons[id]) continue
    if (id === targetId) {
      map[id] = t('selfLabel')
      continue
    }
    const label = getKinshipLabel(zupu.persons, id, targetId)
    map[id] = label || t('relNoRelation')
  }
  return map
})

// ---------- 视口锚定与初始居中 ----------

watch(
  () => [zupu.anchorPersonId, layout.value],
  () => {
    const anchorId = zupu.anchorPersonId
    if (!anchorId || skipAnchor) {
      skipAnchor = false
      prevPositions.clear()
      layout.value.positions.forEach((v, k) => prevPositions.set(k, v))
      if (anchorId) zupu.anchorPersonId = null
      return
    }
    const unitId = layout.value.personToUnit.get(anchorId)
    const newPos = unitId ? layout.value.positions.get(unitId) : undefined
    const oldPos = unitId ? prevPositions.get(unitId) : undefined
    if (newPos && oldPos) {
      const dx = (oldPos.x - newPos.x) * zoom.value
      const dy = (oldPos.y - newPos.y) * zoom.value
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        pan.value = { x: pan.value.x + dx, y: pan.value.y + dy }
      }
    }
    prevPositions.clear()
    layout.value.positions.forEach((v, k) => prevPositions.set(k, v))
    zupu.anchorPersonId = null
  },
)

function centerViewOnSelected(resetZoom = false) {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const vw = rect.width
  const vh = rect.height
  if (resetZoom) {
    zoom.value = 1
  }
  const z = zoom.value
  const targetId = zupu.selectedPersonId
  const unitId = targetId ? layout.value.personToUnit.get(targetId) : undefined
  const pos = unitId ? layout.value.positions.get(unitId) : undefined
  if (pos) {
    const unit = unitId ? layout.value.units.get(unitId) : undefined
    const unitW = unit ? unitWidthFromUnit(unit) : CARD_WIDTH
    const cardCenterX = pos.x + unitW / 2
    const cardCenterY = pos.y + CARD_HEIGHT / 2
    pan.value = { x: vw / 2 - cardCenterX * z, y: vh / 2 - cardCenterY * z }
    return
  }
  if (layout.value.positions.size === 0) return
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [uid, p] of layout.value.positions) {
    const unit = layout.value.units.get(uid)
    const w = unit ? unitWidthFromUnit(unit) : CARD_WIDTH
    if (p.x < minX) minX = p.x
    if (p.x + w > maxX) maxX = p.x + w
    if (p.y < minY) minY = p.y
    if (p.y + CARD_HEIGHT > maxY) maxY = p.y + CARD_HEIGHT
  }
  const treeCenterX = (minX + maxX) / 2
  const treeCenterY = (minY + maxY) / 2
  pan.value = { x: vw / 2 - treeCenterX * z, y: vh / 2 - treeCenterY * z }
}

/** 自动缩放并居中显示整棵谱系树 */
function fitViewToTree() {
  const svg = svgRef.value
  if (!svg || layout.value.positions.size === 0) return
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [uid, p] of layout.value.positions) {
    const unit = layout.value.units.get(uid)
    const w = unit ? unitWidthFromUnit(unit) : CARD_WIDTH
    if (p.x < minX) minX = p.x
    if (p.x + w > maxX) maxX = p.x + w
    if (p.y < minY) minY = p.y
    if (p.y + CARD_HEIGHT > maxY) maxY = p.y + CARD_HEIGHT
  }
  const padX = 24
  const padY = 32
  const treeW = Math.max(1, maxX - minX)
  const treeH = Math.max(1, maxY - minY)
  const fitZoom = Math.min(
    (rect.width - padX * 2) / treeW,
    (rect.height - padY * 2) / treeH,
  )
  const nextZoom = Math.min(1, Math.max(0.2, fitZoom))
  zoom.value = nextZoom
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  pan.value = {
    x: rect.width / 2 - centerX * nextZoom,
    y: rect.height / 2 - centerY * nextZoom,
  }
}

watch(
  () => [zupu.hydrated, layout.value],
  async () => {
    if (initialCenterDone || !zupu.hydrated) return
    if (layout.value.positions.size === 0) return
    await nextTick()
    if (!svgRef.value) return
    fitViewToTree()
    initialCenterDone = true
  },
  { flush: 'post' },
)

watch(
  () => zupu.recenterToken,
  async () => {
    await nextTick()
    fitViewToTree()
  },
  { flush: 'post' },
)

watch(
  () => zupu.layoutMode,
  async () => {
    await nextTick()
    fitViewToTree()
  },
  { flush: 'post' },
)

// ---------- 坐标与布局辅助 ----------

function clientToSvg(clientX, clientY) {
  const svg = svgRef.value
  if (!svg) return { x: 0, y: 0 }
  const rect = svg.getBoundingClientRect()
  return {
    x: (clientX - rect.left - pan.value.x) / zoom.value,
    y: (clientY - rect.top - pan.value.y) / zoom.value,
  }
}

function isEffectiveRoot(personId) {
  const unitId = layout.value.personToUnit.get(personId)
  if (!unitId) return false
  return layout.value.effectiveRootIds.includes(unitId)
}

function findParentUnit(personId) {
  for (const [unitId, unit] of layout.value.units) {
    for (const childUnitId of unit.childrenUnitIds) {
      const childUnit = layout.value.units.get(childUnitId)
      if (
        childUnit &&
        (childUnit.personId === personId || childUnit.spouseIds.includes(personId))
      ) {
        return unitId
      }
    }
  }
  if (isEffectiveRoot(personId) && layout.value.effectiveRootIds.length >= 2) {
    return ROOTS_KEY
  }
  return null
}

function getSiblingPersonIds(parentUnitId, draggedPersonId) {
  if (parentUnitId === ROOTS_KEY) {
    return layout.value.effectiveRootIds.map((uid) => {
      const u = layout.value.units.get(uid)
      return u?.personId ?? uid
    })
  }
  const parentUnit = layout.value.units.get(parentUnitId)
  if (!parentUnit) return []
  const ids = []
  for (const childUnitId of parentUnit.childrenUnitIds) {
    const childUnit = layout.value.units.get(childUnitId)
    if (childUnit) {
      if (
        childUnit.personId === draggedPersonId ||
        childUnit.spouseIds.includes(draggedPersonId)
      ) {
        ids.push(draggedPersonId)
      } else {
        ids.push(childUnit.personId)
      }
    }
  }
  return ids
}

function unitWidthFromUnit(unit) {
  const personCount = 1 + unit.spouseIds.length
  return CARD_WIDTH * personCount + COUPLE_GAP * (personCount - 1)
}

// ---------- 滚轮缩放 ----------

function handleWheel(e) {
  e.preventDefault()
  const delta = e.deltaY > 0 ? 0.9 : 1.1
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const cx = e.clientX - rect.left
  const cy = e.clientY - rect.top
  const prevZoom = zoom.value
  const prevPan = pan.value
  const newZoom = Math.min(3, Math.max(0.2, prevZoom * delta))
  const scale = newZoom / prevZoom
  zoom.value = newZoom
  pan.value = {
    x: cx - (cx - prevPan.x) * scale,
    y: cy - (cy - prevPan.y) * scale,
  }
}

// ---------- 鼠标与触摸交互 ----------

function handleCardDragStart(personId, clientX, clientY) {
  if (!canEditZupu.value || zupu.layoutMode === 'dag') return
  const parentUnitId = findParentUnit(personId)
  const person = zupu.persons[personId]
  const svgPos = clientToSvg(clientX, clientY)
  const unitId = layout.value.personToUnit.get(personId)
  const pos = unitId ? layout.value.positions.get(unitId) : undefined
  dragState = {
    personId,
    parentUnitId: parentUnitId ?? '',
    startClientX: clientX,
    startClientY: clientY,
    startSvgX: pos?.x ?? svgPos.x,
    startSvgY: pos?.y ?? svgPos.y,
    currentSvgX: pos?.x ?? svgPos.x,
    currentSvgY: pos?.y ?? svgPos.y,
    isDragging: false,
    mode: 'undecided',
    startGeneration: person?.generation ?? 1,
  }
}

function handleMouseDown(e) {
  if (e.button !== 0) return
  if (dragState) return
  if (zupu.selectMode && !zupu.moveTargetMode) {
    const svgPos = clientToSvg(e.clientX, e.clientY)
    rubberBandStart.value = svgPos
    rubberBand.value = { sx: svgPos.x, sy: svgPos.y, ex: svgPos.x, ey: svgPos.y }
    return
  }
  isPanning.value = true
  panStart.x = e.clientX
  panStart.y = e.clientY
  panStart.panX = pan.value.x
  panStart.panY = pan.value.y
}

function handleMouseMove(e) {
  if (rubberBandStart.value && !dragState) {
    const svgPos = clientToSvg(e.clientX, e.clientY)
    if (rubberBand.value) {
      rubberBand.value = {
        ...rubberBand.value,
        ex: svgPos.x,
        ey: svgPos.y,
      }
    }
    return
  }
  if (dragState) {
    const dx = e.clientX - dragState.startClientX
    const dy = e.clientY - dragState.startClientY
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (!dragState.isDragging && dist > 5) {
      dragState.isDragging = true
      if (Math.abs(dy) > Math.abs(dx)) {
        dragState.mode = 'generation-drag'
      } else {
        const parentUnitId = dragState.parentUnitId
        const canReorder =
          parentUnitId &&
          (parentUnitId === ROOTS_KEY ||
            (layout.value.units.get(parentUnitId)?.childrenUnitIds.length ?? 0) >= 2)
        dragState.mode = canReorder ? 'sibling-reorder' : 'generation-drag'
      }
    }
    if (dragState.isDragging) {
      const svgPos = clientToSvg(e.clientX, e.clientY)
      dragState.currentSvgX = svgPos.x - CARD_WIDTH / 2
      dragState.currentSvgY = svgPos.y - CARD_HEIGHT / 2
      dragRender.value = { ...dragState }
    }
    return
  }
  if (!isPanning.value) return
  pan.value = {
    x: panStart.panX + (e.clientX - panStart.x),
    y: panStart.panY + (e.clientY - panStart.y),
  }
}

function commitDragOrder(drag) {
  const siblingIds = getSiblingPersonIds(drag.parentUnitId, drag.personId)
  const draggedX = drag.currentSvgX
  const siblingXPositions = []
  for (const sid of siblingIds) {
    if (sid === drag.personId) {
      siblingXPositions.push({ personId: sid, x: draggedX })
    } else {
      const unitId = layout.value.personToUnit.get(sid)
      const pos = unitId ? layout.value.positions.get(unitId) : undefined
      if (pos) siblingXPositions.push({ personId: sid, x: pos.x })
    }
  }
  siblingXPositions.sort((a, b) => a.x - b.x)
  const newOrder = siblingXPositions.map((s) => s.personId)
  skipAnchor = true
  if (drag.parentUnitId === ROOTS_KEY) {
    setSiblingOrder(ROOTS_KEY, newOrder)
  } else {
    const parentUnit = layout.value.units.get(drag.parentUnitId)
    if (parentUnit) setSiblingOrder(parentUnit.personId, newOrder)
  }
}

function commitGenerationDrag(drag) {
  const rowHeight = CARD_HEIGHT + V_GAP
  const draggedCenterY = drag.currentSvgY + CARD_HEIGHT / 2
  const newGen = Math.round(draggedCenterY / rowHeight)
  if (newGen !== drag.startGeneration) {
    skipAnchor = true
    setGeneration(drag.personId, newGen)
  }
}

function handleMouseUp() {
  if (dragState?.isDragging) {
    if (dragState.mode === 'generation-drag') commitGenerationDrag(dragState)
    else if (dragState.mode === 'sibling-reorder') commitDragOrder(dragState)
    dragState = null
    dragRender.value = null
    return
  }
  dragState = null
  dragRender.value = null
  isPanning.value = false
}

function getTouchDistance(t1, t2) {
  const dx = t1.clientX - t2.clientX
  const dy = t1.clientY - t2.clientY
  return Math.sqrt(dx * dx + dy * dy)
}

function handleTouchStart(e) {
  if (e.touches.length === 2) {
    dragState = null
    isTouchPanning = false
    const dist = getTouchDistance(e.touches[0], e.touches[1])
    const svg = svgRef.value
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left
    const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top
    pinchState = {
      initialDistance: dist,
      initialZoom: zoom.value,
      initialPanX: pan.value.x,
      initialPanY: pan.value.y,
      centerX: cx,
      centerY: cy,
    }
    return
  }
  if (e.touches.length === 1 && !dragState) {
    isTouchPanning = true
    touchPanStart.x = e.touches[0].clientX
    touchPanStart.y = e.touches[0].clientY
    touchPanStart.panX = pan.value.x
    touchPanStart.panY = pan.value.y
  }
}

function handleTouchMove(e) {
  if (e.touches.length === 2 && pinchState) {
    const dist = getTouchDistance(e.touches[0], e.touches[1])
    const scale = dist / pinchState.initialDistance
    const newZoom = Math.min(3, Math.max(0.2, pinchState.initialZoom * scale))
    const zoomRatio = newZoom / pinchState.initialZoom
    const cx = pinchState.centerX
    const cy = pinchState.centerY
    zoom.value = newZoom
    pan.value = {
      x: cx - (cx - pinchState.initialPanX) * zoomRatio,
      y: cy - (cy - pinchState.initialPanY) * zoomRatio,
    }
    return
  }
  if (dragState && e.touches.length === 1) {
    const touch = e.touches[0]
    const dx = touch.clientX - dragState.startClientX
    const dy = touch.clientY - dragState.startClientY
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (!dragState.isDragging && dist > 10) {
      dragState.isDragging = true
      isTouchPanning = false
      if (Math.abs(dy) > Math.abs(dx)) {
        dragState.mode = 'generation-drag'
      } else {
        const parentUnitId = dragState.parentUnitId
        const canReorder =
          parentUnitId &&
          (parentUnitId === ROOTS_KEY ||
            (layout.value.units.get(parentUnitId)?.childrenUnitIds.length ?? 0) >= 2)
        dragState.mode = canReorder ? 'sibling-reorder' : 'generation-drag'
      }
    }
    if (dragState.isDragging) {
      const svgPos = clientToSvg(touch.clientX, touch.clientY)
      dragState.currentSvgX = svgPos.x - CARD_WIDTH / 2
      dragState.currentSvgY = svgPos.y - CARD_HEIGHT / 2
      dragRender.value = { ...dragState }
    }
    return
  }
  if (isTouchPanning && e.touches.length === 1) {
    const touch = e.touches[0]
    pan.value = {
      x: touchPanStart.panX + (touch.clientX - touchPanStart.x),
      y: touchPanStart.panY + (touch.clientY - touchPanStart.y),
    }
  }
}

function handleTouchEnd(e) {
  if (e.touches.length < 2) {
    pinchState = null
  }
  if (e.touches.length === 0) {
    if (dragState?.isDragging) {
      if (dragState.mode === 'generation-drag') commitGenerationDrag(dragState)
      else if (dragState.mode === 'sibling-reorder') commitDragOrder(dragState)
    }
    dragState = null
    dragRender.value = null
    isTouchPanning = false
  }
}

function finishRubberBand() {
  if (rubberBandStart.value) {
    const rb = rubberBand.value
    if (rb) {
      const dx = Math.abs(rb.ex - rb.sx)
      const dy = Math.abs(rb.ey - rb.sy)
      if (dx > 5 || dy > 5) {
        const minX = Math.min(rb.sx, rb.ex)
        const maxX = Math.max(rb.sx, rb.ex)
        const minY = Math.min(rb.sy, rb.ey)
        const maxY = Math.max(rb.sy, rb.ey)
        const newIds = new Set(zupu.selectedIds)
        layout.value.units.forEach((unit) => {
          const pos = layout.value.positions.get(unit.id)
          if (!pos) return
          const orderedIds = computeUnitPersonOrder(
            unit.personId,
            unit.spouseIds,
            zupu.persons,
            zupu.spouseOrder,
          )
          orderedIds.forEach((pid, idx) => {
            const px = pos.x + idx * (CARD_WIDTH + COUPLE_GAP)
            const py = pos.y
            if (
              px + CARD_WIDTH >= minX &&
              px <= maxX &&
              py + CARD_HEIGHT >= minY &&
              py <= maxY
            ) {
              newIds.add(pid)
            }
          })
        })
        setSelectedIds(Array.from(newIds))
      }
    }
    rubberBandStart.value = null
    rubberBand.value = null
  }
  if (dragState?.isDragging) {
    if (dragState.mode === 'generation-drag') commitGenerationDrag(dragState)
    else if (dragState.mode === 'sibling-reorder') commitDragOrder(dragState)
  }
  dragState = null
  dragRender.value = null
  isPanning.value = false
}

// ---------- 连线与卡片渲染数据 ----------

const coupleLines = computed(() => {
  const lines = []
  layout.value.units.forEach((unit) => {
    const pos = layout.value.positions.get(unit.id)
    if (!pos) return
    if (unit.spouseIds.length > 0) {
      const orderedIds = computeUnitPersonOrder(
        unit.personId,
        unit.spouseIds,
        zupu.persons,
        zupu.spouseOrder,
      )
      for (let i = 0; i < orderedIds.length - 1; i++) {
        const x1 = pos.x + (i + 1) * CARD_WIDTH + i * COUPLE_GAP
        const y1 = pos.y + CARD_HEIGHT / 2
        const x2 = x1 + COUPLE_GAP
        lines.push({ key: `couple-${unit.id}-${i}`, x1, y1, x2, y2: y1 })
      }
    }
  })
  return lines
})

const treeLines = computed(() => {
  const lines = []
  if (zupu.layoutMode === 'dag') return lines
  layout.value.units.forEach((unit) => {
    const pos = layout.value.positions.get(unit.id)
    if (!pos) return
    if (unit.collapsed || unit.childrenUnitIds.length === 0) return
    const uw = unitWidthFromUnit(unit)
    const parentCenterX = pos.x + uw / 2
    const parentBottomY = pos.y + CARD_HEIGHT
    const midY = parentBottomY + (V_GAP + 20) / 2

    const parentPerson = zupu.persons[unit.personId]
    const parentChildrenSet = new Set()
    if (parentPerson) for (const cid of parentPerson.childrenIds) parentChildrenSet.add(cid)
    for (const sid of unit.spouseIds) {
      const sp = zupu.persons[sid]
      if (sp) for (const cid of sp.childrenIds) parentChildrenSet.add(cid)
    }

    const childXPositions = []
    const childLines = []
    for (const childUnitId of unit.childrenUnitIds) {
      const childPos = layout.value.positions.get(childUnitId)
      const childUnit = layout.value.units.get(childUnitId)
      if (!childPos || !childUnit) continue
      const orderedChildIds = computeUnitPersonOrder(
        childUnit.personId,
        childUnit.spouseIds,
        zupu.persons,
        zupu.spouseOrder,
      )
      const matchingChildPersonIds = orderedChildIds.filter((pid) =>
        parentChildrenSet.has(pid),
      )
      if (matchingChildPersonIds.length === 0) {
        matchingChildPersonIds.push(childUnit.personId)
      }
      for (const childPersonId of matchingChildPersonIds) {
        const childIdx = Math.max(0, orderedChildIds.indexOf(childPersonId))
        const childCenterX =
          childPos.x + childIdx * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
        childXPositions.push(childCenterX)
        childLines.push({
          key: `child-up-${childUnitId}-${childPersonId}`,
          x1: childCenterX,
          y1: midY,
          x2: childCenterX,
          y2: childPos.y,
        })
      }
    }

    if (childXPositions.length > 0) {
      lines.push({
        key: `parent-down-${unit.id}`,
        x1: parentCenterX,
        y1: parentBottomY,
        x2: parentCenterX,
        y2: midY,
      })
      lines.push(...childLines)
      const allX = [parentCenterX, ...childXPositions]
      const minX = Math.min(...allX)
      const maxX = Math.max(...allX)
      if (minX !== maxX) {
        lines.push({ key: `hline-${unit.id}`, x1: minX, y1: midY, x2: maxX, y2: midY })
      }
    }
  })
  return lines
})

const crossLines = computed(() => {
  const lines = []
  if (zupu.layoutMode === 'dag') return lines
  for (const link of layout.value.crossTreeLinks) {
    const parentPos = layout.value.positions.get(link.parentUnitId)
    const parentUnit = layout.value.units.get(link.parentUnitId)
    if (!parentPos || !parentUnit) continue
    const childUnitId = layout.value.personToUnit.get(link.childPersonId)
    if (!childUnitId) continue
    const childPos = layout.value.positions.get(childUnitId)
    const childUnit = layout.value.units.get(childUnitId)
    if (!childPos || !childUnit) continue
    const parentW = unitWidthFromUnit(parentUnit)
    const parentBottomX = parentPos.x + parentW / 2
    const parentBottomY = parentPos.y + CARD_HEIGHT
    const childPerson = zupu.persons[link.childPersonId]
    let childTopX
    if (childPerson) {
      const orderedIds = computeUnitPersonOrder(
        childUnit.personId,
        childUnit.spouseIds,
        zupu.persons,
        zupu.spouseOrder,
      )
      const idx = Math.max(0, orderedIds.indexOf(link.childPersonId))
      childTopX = childPos.x + idx * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
    } else {
      childTopX = childPos.x + CARD_WIDTH / 2
    }
    const childTopY = childPos.y
    const bendY = parentBottomY + 15
    lines.push({
      key: `cross-${link.parentUnitId}-${link.childPersonId}`,
      points: `${parentBottomX},${parentBottomY} ${parentBottomX},${bendY} ${childTopX},${bendY} ${childTopX},${childTopY}`,
    })
  }
  return lines
})

const pathLines = computed(() => {
  const path = zupu.relationPath
  if (!path || path.length < 2 || zupu.layoutMode === 'dag') return []
  const lines = []
  for (let i = 0; i < path.length - 1; i++) {
    const aId = path[i]
    const bId = path[i + 1]
    const aUnit = layout.value.personToUnit.get(aId)
    const bUnit = layout.value.personToUnit.get(bId)
    if (!aUnit || !bUnit) continue
    const aPos = layout.value.positions.get(aUnit)
    const bPos = layout.value.positions.get(bUnit)
    if (!aPos || !bPos) continue
    const aUnitData = layout.value.units.get(aUnit)
    const bUnitData = layout.value.units.get(bUnit)
    const aIdx = aUnitData
      ? computeUnitPersonOrder(
          aUnitData.personId,
          aUnitData.spouseIds,
          zupu.persons,
          zupu.spouseOrder,
        ).indexOf(aId)
      : 0
    const bIdx = bUnitData
      ? computeUnitPersonOrder(
          bUnitData.personId,
          bUnitData.spouseIds,
          zupu.persons,
          zupu.spouseOrder,
        ).indexOf(bId)
      : 0
    const ax = aPos.x + Math.max(0, aIdx) * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
    const ay = aPos.y + CARD_HEIGHT / 2
    const bx = bPos.x + Math.max(0, bIdx) * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
    const by = bPos.y + CARD_HEIGHT / 2
    lines.push({ key: `path-hl-${i}`, x1: ax, y1: ay, x2: bx, y2: by })
  }
  return lines
})

const dagEdges = computed(() => {
  if (zupu.layoutMode !== 'dag') return []
  const edges = []
  const seen = new Set()
  const personsObj = zupu.persons
  layout.value.units.forEach((unit) => {
    const parentPos = layout.value.positions.get(unit.id)
    if (!parentPos) return
    const parentOrdered = computeUnitPersonOrder(
      unit.personId,
      unit.spouseIds,
      personsObj,
      zupu.spouseOrder,
    )
    parentOrdered.forEach((pid, pIdx) => {
      const person = personsObj[pid]
      if (!person) return
      const parentX =
        parentPos.x + pIdx * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
      const parentY = parentPos.y + CARD_HEIGHT
      for (const cid of person.childrenIds) {
        if (!personsObj[cid]) continue
        const childUnitId = layout.value.personToUnit.get(cid)
        if (!childUnitId || childUnitId === unit.id) continue
        const childUnit = layout.value.units.get(childUnitId)
        const childPos = layout.value.positions.get(childUnitId)
        if (!childUnit || !childPos) continue
        const key = `${pid}->${cid}`
        if (seen.has(key)) continue
        seen.add(key)
        const childOrdered = computeUnitPersonOrder(
          childUnit.personId,
          childUnit.spouseIds,
          personsObj,
          zupu.spouseOrder,
        )
        const childIdx = Math.max(0, childOrdered.indexOf(cid))
        const childX =
          childPos.x + childIdx * (CARD_WIDTH + COUPLE_GAP) + CARD_WIDTH / 2
        const childY = childPos.y
        const ctrlY = parentY + Math.max(24, (childY - parentY) / 2)
        edges.push({
          key,
          d: `M ${parentX} ${parentY} C ${parentX} ${ctrlY}, ${childX} ${ctrlY}, ${childX} ${childY}`,
        })
      }
    })
  })
  return edges
})

const cardItems = computed(() => {
  const items = []
  const showPath = zupu.relationMode && zupu.relationPath
  layout.value.units.forEach((unit) => {
    const pos = layout.value.positions.get(unit.id)
    if (!pos) return
    const primary = zupu.persons[unit.personId]
    if (!primary) return
    const primaryHasChildren =
      unit.childrenUnitIds.length > 0 || layout.value.crossTreeParentUnits.has(unit.id)
    const orderedIds = computeUnitPersonOrder(
      unit.personId,
      unit.spouseIds,
      zupu.persons,
      zupu.spouseOrder,
    )
    orderedIds.forEach((pid, idx) => {
      const person = zupu.persons[pid]
      if (!person) return
      items.push({
        person,
        x: pos.x + idx * (CARD_WIDTH + COUPLE_GAP),
        y: pos.y,
        isSpouse: pid !== unit.personId,
        hasChildren: primaryHasChildren,
        isCollapsed: unit.collapsed,
        hasParents: person.parentIds.length > 0,
        isParentCollapsed: !!person.parentCollapsed,
        isDragSource: dragRender.value?.personId === person.id,
        relationMode: zupu.relationMode,
        hasPath: !!showPath,
        isOnPath: showPath ? pathSet.value.has(person.id) : false,
        isPathEnd: pathEndSet.value.has(person.id),
        selectMode: zupu.selectMode,
        isSelected: selectedIdsSet.value.has(person.id),
        moveTargetMode: zupu.moveTargetMode,
        relationLabel: relationTargetId.value
          ? relationLabels.value[person.id] || ''
          : '',
        isRelationSelf: relationTargetId.value === person.id,
      })
    })
  })
  return items
})

const rubberBandRect = computed(() => {
  const rb = rubberBand.value
  if (!rb) return null
  return {
    x: Math.min(rb.sx, rb.ex),
    y: Math.min(rb.sy, rb.ey),
    width: Math.abs(rb.ex - rb.sx),
    height: Math.abs(rb.ey - rb.sy),
  }
})

const generationGuide = computed(() => {
  const drag = dragRender.value
  if (!drag?.isDragging || drag.mode !== 'generation-drag') return null
  const rowHeight = CARD_HEIGHT + V_GAP
  const draggedCenterY = drag.currentSvgY + CARD_HEIGHT / 2
  const targetGen = Math.round(draggedCenterY / rowHeight)
  const targetY = targetGen * rowHeight
  let minX = -200
  let maxX = 1000
  for (const pos of layout.value.positions.values()) {
    minX = Math.min(minX, pos.x - 50)
    maxX = Math.max(maxX, pos.x + CARD_WIDTH + 50)
  }
  return { targetGen, targetY, minX, width: maxX - minX }
})

const dragGhost = computed(() => {
  const drag = dragRender.value
  if (!drag?.isDragging) return null
  const person = zupu.persons[drag.personId]
  if (!person) return null
  return {
    person,
    chars: [...person.name],
    genderClass:
      person.gender === 'male' ? 'male' : person.gender === 'female' ? 'female' : '',
  }
})

function onMoveTargetPick(targetId) {
  movePersonsToParent(zupu.selectedIds, targetId)
}

function onShowFamilyIntro(id) {
  setFamilyIntroPersonId(id)
}

function deleteSelected() {
  if (window.confirm(t('confirmDeleteMultiple', { count: zupu.selectedIds.length }))) {
    removePersons(zupu.selectedIds)
  }
}

function zoomIn() {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const cx = rect.width / 2
  const cy = rect.height / 2
  const prev = zoom.value
  const next = Math.min(3, prev * 1.2)
  const scale = next / prev
  const p = pan.value
  zoom.value = next
  pan.value = { x: cx - (cx - p.x) * scale, y: cy - (cy - p.y) * scale }
}

function zoomOut() {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const cx = rect.width / 2
  const cy = rect.height / 2
  const prev = zoom.value
  const next = Math.max(0.2, prev * 0.8)
  const scale = next / prev
  const p = pan.value
  zoom.value = next
  pan.value = { x: cx - (cx - p.x) * scale, y: cy - (cy - p.y) * scale }
}

function resetView() {
  fitViewToTree()
}

function handleViewportResize() {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  if (lastViewportSize) {
    const dw = rect.width - lastViewportSize.width
    const dh = rect.height - lastViewportSize.height
    if (Math.abs(dw) > 0.5 || Math.abs(dh) > 0.5) {
      if (initialCenterDone) {
        pan.value = { x: pan.value.x + dw / 2, y: pan.value.y + dh / 2 }
      }
    }
  }
  lastViewportSize = { width: rect.width, height: rect.height }
}

onMounted(() => {
  svgRef.value?.addEventListener('wheel', handleWheel, { passive: false })
  window.addEventListener('mouseup', finishRubberBand)
  if (typeof ResizeObserver !== 'undefined' && svgRef.value) {
    resizeObserver = new ResizeObserver(handleViewportResize)
    resizeObserver.observe(svgRef.value)
  } else {
    window.addEventListener('resize', handleViewportResize)
  }
})

onBeforeUnmount(() => {
  svgRef.value?.removeEventListener('wheel', handleWheel)
  window.removeEventListener('mouseup', finishRubberBand)
  window.removeEventListener('resize', handleViewportResize)
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div class="family-tree-container">
    <div
      v-if="zupu.hydrated && Object.keys(zupu.persons).length === 0 && !zupu.showTreeManager"
      class="family-tree-empty-hint"
    >
      暂无族谱数据{{ canEditZupu ? '，点击「族谱管理」创建或加载样例' : '' }}
    </div>

    <svg
      ref="svgRef"
      class="family-tree-svg"
      :class="{
        'is-dragging': dragRender?.isDragging,
        'select-mode': zupu.selectMode,
      }"
      @mousedown="handleMouseDown"
      @mousemove="handleMouseMove"
      @mouseup="handleMouseUp"
      @touchstart="handleTouchStart"
      @touchmove="handleTouchMove"
      @touchend="handleTouchEnd"
    >
      <defs>
        <marker
          id="zupu-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" class="dag-arrow-head" />
        </marker>
      </defs>
      <g :transform="`translate(${pan.x}, ${pan.y}) scale(${zoom})`">
        <line
          v-for="l in coupleLines"
          :key="l.key"
          :x1="l.x1"
          :y1="l.y1"
          :x2="l.x2"
          :y2="l.y2"
          class="connector-couple"
        />
        <line
          v-for="l in treeLines"
          :key="l.key"
          :x1="l.x1"
          :y1="l.y1"
          :x2="l.x2"
          :y2="l.y2"
          class="connector-line"
        />
        <polyline
          v-for="l in crossLines"
          :key="l.key"
          :points="l.points"
          class="connector-cross"
        />
        <line
          v-for="l in pathLines"
          :key="l.key"
          :x1="l.x1"
          :y1="l.y1"
          :x2="l.x2"
          :y2="l.y2"
          class="connector-path-highlight"
        />
        <path
          v-for="e in dagEdges"
          :key="e.key"
          :d="e.d"
          class="connector-dag"
          marker-end="url(#zupu-arrow)"
        />

        <PersonCard
          v-for="item in cardItems"
          :key="item.person.id"
          v-bind="item"
          @add-relation="addingForPersonId = $event"
          @drag-start="handleCardDragStart"
          @move-target-pick="onMoveTargetPick"
          @show-family-intro="onShowFamilyIntro"
        />

        <rect
          v-if="rubberBandRect"
          :x="rubberBandRect.x"
          :y="rubberBandRect.y"
          :width="rubberBandRect.width"
          :height="rubberBandRect.height"
          class="rubber-band-rect"
        />

        <g v-if="generationGuide" class="generation-guide">
          <rect
            :x="generationGuide.minX"
            :y="generationGuide.targetY - 5"
            :width="generationGuide.width"
            :height="CARD_HEIGHT + 10"
            rx="4"
          />
          <text
            :x="generationGuide.minX + 8"
            :y="generationGuide.targetY + CARD_HEIGHT / 2 + 4"
            class="generation-guide-label"
          >
            {{ t('generationGuide', { gen: generationGuide.targetGen }) }}
          </text>
        </g>

        <g
          v-if="dragRender?.isDragging && dragGhost"
          class="person-card drag-ghost"
          :class="dragGhost.genderClass"
          :transform="`translate(${dragRender.currentSvgX}, ${dragRender.currentSvgY})`"
        >
          <ellipse
            v-if="dragGhost.genderClass === 'male'"
            :cx="CARD_WIDTH / 2"
            :cy="CARD_HEIGHT / 2"
            :rx="CARD_WIDTH / 2"
            :ry="CARD_HEIGHT / 2"
            class="card-bg"
          />
          <rect
            v-else
            :width="CARD_WIDTH"
            :height="CARD_HEIGHT"
            :rx="dragGhost.genderClass === 'female' ? 0 : 8"
            :ry="dragGhost.genderClass === 'female' ? 0 : 8"
            class="card-bg"
          />
          <text
            v-for="(char, i) in dragGhost.chars"
            :key="i"
            :x="CARD_WIDTH / 2"
            :y="16 + i * 17"
            text-anchor="middle"
            class="card-name"
          >{{ char }}</text>
        </g>
      </g>
    </svg>

    <div class="zoom-controls">
      <button @click="zoomIn">+</button>
      <span>{{ Math.round(zoom * 100) }}%</span>
      <button @click="zoomOut">-</button>
      <button @click="resetView">↺</button>
    </div>

    <AddPersonDialog
      v-if="addingForPersonId"
      :target-person-id="addingForPersonId"
      @close="addingForPersonId = null"
    />

    <FamilyIntroModal />

    <div v-if="zupu.selectMode && zupu.selectedIds.length > 0" class="select-action-bar">
      <span class="select-count">
        {{ t('selectedCount', { count: zupu.selectedIds.length }) }}
      </span>
      <button class="select-action-btn danger" @click="deleteSelected">
        {{ t('delete') }}
      </button>
      <button
        class="select-action-btn primary"
        :disabled="zupu.moveTargetMode"
        @click="setMoveTargetMode(true)"
      >
        {{ zupu.moveTargetMode ? t('clickTarget') : t('moveTo') }}
      </button>
      <button class="select-action-btn" @click="clearSelection">
        {{ t('deselect') }}
      </button>
    </div>

    <div v-if="zupu.moveTargetMode" class="select-hint-bar">
      {{ t('clickTargetHint') }}
    </div>
  </div>
</template>
