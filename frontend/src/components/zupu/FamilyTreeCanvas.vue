<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import {
  computeLayout,
  computeUnitPersonOrder,
  getLayoutConstants,
} from '../../zupu/layout/engine'
import { computeCytoGraph } from '../../zupu/layout/cytoLayout'
import PersonCard from './PersonCard.vue'
import AddPersonDialog from './AddPersonDialog.vue'
import FamilyIntroModal from './FamilyIntroModal.vue'
import { useMediaQuery } from '../../composables/useMediaQuery'
import {
  getKinshipLabel,
} from '../../zupu/utils/relationshipChain'
import {
  zupu,
  canEditZupu,
  setSiblingOrder,
  setGeneration,
  setFamilyIntroPersonId,
  selectPerson,
  pickRelationNode,
} from '../../store/zupu'

const ROOTS_KEY = '__roots__'
const { CARD_WIDTH, CARD_HEIGHT, COUPLE_GAP, V_GAP } = getLayoutConstants()

// 手机竖屏时谱系图横向展开（世代从左到右），避免窄屏下代际纵向堆叠横向过宽
const isPortraitMobile = useMediaQuery('(orientation: portrait) and (max-width: 899px)')
const orientation = computed(() => (isPortraitMobile.value ? 'LR' : 'TB'))
const isLR = computed(() => orientation.value === 'LR')
// 横向布局时卡片也旋转为横版（宽高互换）
const cardW = computed(() => (isLR.value ? CARD_HEIGHT : CARD_WIDTH))
const cardH = computed(() => (isLR.value ? CARD_WIDTH : CARD_HEIGHT))
const octagonPoints = computed(() => {
  const w = cardW.value
  const h = cardH.value
  const c = Math.round(Math.min(w, h) * 0.24)
  return `${c},0 ${w - c},0 ${w},${c} ${w},${h - c} ${w - c},${h} ${c},${h} 0,${h - c} 0,${c}`
})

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

const prevPositions = new Map()
let skipAnchor = false
let initialCenterDone = false
let resizeObserver = null
let lastViewportSize = null

const layout = computed(() =>
  computeLayout(
    zupu.persons,
    zupu.siblingOrder,
    zupu.layoutMode,
    orientation.value,
    zupu.spouseOrder,
  ),
)

// Cytoscape 风格关系网：节点大小按相关线条数（度数）映射
const cytoGraph = computed(() =>
  zupu.layoutMode === 'cyto' ? computeCytoGraph(zupu.persons) : null,
)
const cytoNodeMap = computed(() => {
  const map = new Map()
  if (cytoGraph.value) {
    for (const node of cytoGraph.value.nodes) map.set(node.id, node)
  }
  return map
})
const cytoEdges = computed(() => {
  const graph = cytoGraph.value
  if (!graph) return []
  const map = cytoNodeMap.value
  const result = []
  for (const e of graph.edges) {
    const a = map.get(e.source)
    const b = map.get(e.target)
    if (!a || !b) continue
    const spouse = e.sourceSpouse ? map.get(e.sourceSpouse) : null
    const sx = spouse ? (a.x + spouse.x) / 2 : a.x
    const sy = spouse ? (a.y + spouse.y) / 2 : a.y
    const dx = b.x - sx
    const dy = b.y - sy
    const dist = Math.hypot(dx, dy) || 1
    const ux = dx / dist
    const uy = dy / dist
    const padA = spouse ? 0 : a.r + 3
    const padB = b.r + (e.kind === 'spouse' ? 3 : 9)
    result.push({
      key: e.key,
      kind: e.kind,
      x1: sx + ux * padA,
      y1: sy + uy * padA,
      x2: b.x - ux * padB,
      y2: b.y - uy * padB,
    })
  }
  return result
})

function cytoOctagonPoints(r) {
  const c = Math.round(r * 2 * 0.24)
  return `${-r + c},${-r} ${r - c},${-r} ${r},${-r + c} ${r},${r - c} ${r - c},${r} ${-r + c},${r} ${-r},${r - c} ${-r},${-r + c}`
}

function cytoNodeFont(r) {
  return Math.max(9, Math.min(14, Math.round(r * 0.45)))
}

function onCytoNodeClick(node) {
  if (zupu.relationMode) pickRelationNode(node.id)
  else selectPerson(node.id)
}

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

function getGraphBounds() {
  if (cytoGraph.value) {
    const nodes = cytoGraph.value.nodes
    if (nodes.length === 0) return null
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const n of nodes) {
      if (n.x - n.r < minX) minX = n.x - n.r
      if (n.x + n.r > maxX) maxX = n.x + n.r
      if (n.y - n.r < minY) minY = n.y - n.r
      if (n.y + n.r > maxY) maxY = n.y + n.r
    }
    return { minX, maxX, minY, maxY }
  }
  if (layout.value.positions.size === 0) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [uid, p] of layout.value.positions) {
    const unit = layout.value.units.get(uid)
    const ext = unit ? unitExtent(unit) : { w: cardW.value, h: cardH.value }
    if (p.x < minX) minX = p.x
    if (p.x + ext.w > maxX) maxX = p.x + ext.w
    if (p.y < minY) minY = p.y
    if (p.y + ext.h > maxY) maxY = p.y + ext.h
  }
  return { minX, maxX, minY, maxY }
}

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
  if (cytoGraph.value) {
    const node = targetId ? cytoNodeMap.value.get(targetId) : null
    if (node) {
      pan.value = { x: vw / 2 - node.x * z, y: vh / 2 - node.y * z }
      return
    }
  }
  const unitId = targetId ? layout.value.personToUnit.get(targetId) : undefined
  const pos = unitId ? layout.value.positions.get(unitId) : undefined
  if (pos && !cytoGraph.value) {
    const unit = unitId ? layout.value.units.get(unitId) : undefined
    let offset = { x: 0, y: 0 }
    if (unit && targetId) {
      const ordered = unitPersonIds(unit)
      offset = personOffset(Math.max(0, ordered.indexOf(targetId)))
    }
    const cardCenterX = pos.x + offset.x + cardW.value / 2
    const cardCenterY = pos.y + offset.y + cardH.value / 2
    pan.value = { x: vw / 2 - cardCenterX * z, y: vh / 2 - cardCenterY * z }
    return
  }
  const bounds = getGraphBounds()
  if (!bounds) return
  const treeCenterX = (bounds.minX + bounds.maxX) / 2
  const treeCenterY = (bounds.minY + bounds.maxY) / 2
  pan.value = { x: vw / 2 - treeCenterX * z, y: vh / 2 - treeCenterY * z }
}

/** 自动缩放并居中显示整棵谱系树 */
function fitViewToTree() {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const bounds = getGraphBounds()
  if (!bounds) return
  const { minX, maxX, minY, maxY } = bounds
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
  () => [zupu.hydrated, layout.value, cytoGraph.value],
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

watch(
  orientation,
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

/** 家庭单元在当前排布方向下的物理外接尺寸（横向布局时夫妻改为上下堆叠） */
function unitExtent(unit) {
  const personCount = unit ? 1 + unit.spouseIds.length : 1
  if (isLR.value) {
    return {
      w: cardW.value,
      h: cardH.value * personCount + COUPLE_GAP * (personCount - 1),
    }
  }
  return {
    w: cardW.value * personCount + COUPLE_GAP * (personCount - 1),
    h: cardH.value,
  }
}

/** 单元内第 idx 张卡片相对单元原点的偏移 */
function personOffset(idx) {
  return isLR.value
    ? { x: 0, y: idx * (cardH.value + COUPLE_GAP) }
    : { x: idx * (cardW.value + COUPLE_GAP), y: 0 }
}

// 家庭单元内成员（主要是夫妻）的排列顺序统一由布局引擎给出（图谱模式经过距离/交叉优化）
function unitPersonIds(unit) {
  const custom = layout.value.cardOrders?.get(unit.id)
  if (custom && custom.length) return custom
  return computeUnitPersonOrder(
    unit.personId,
    unit.spouseIds,
    zupu.persons,
    zupu.spouseOrder,
  )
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
  const unit = unitId ? layout.value.units.get(unitId) : undefined
  let offset = { x: 0, y: 0 }
  if (unit) {
    const ordered = unitPersonIds(unit)
    offset = personOffset(Math.max(0, ordered.indexOf(personId)))
  }
  const originX = pos ? pos.x + offset.x : svgPos.x
  const originY = pos ? pos.y + offset.y : svgPos.y
  dragState = {
    personId,
    parentUnitId: parentUnitId ?? '',
    startClientX: clientX,
    startClientY: clientY,
    startSvgX: originX,
    startSvgY: originY,
    currentSvgX: originX,
    currentSvgY: originY,
    isDragging: false,
    mode: 'undecided',
    startGeneration: person?.generation ?? 1,
  }
}

function handleMouseDown(e) {
  if (e.button !== 0) return
  if (dragState) return
  isPanning.value = true
  panStart.x = e.clientX
  panStart.y = e.clientY
  panStart.panX = pan.value.x
  panStart.panY = pan.value.y
}

function handleMouseMove(e) {
  if (dragState) {
    const dx = e.clientX - dragState.startClientX
    const dy = e.clientY - dragState.startClientY
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (!dragState.isDragging && dist > 5) {
      dragState.isDragging = true
      const alongGeneration = isLR.value ? Math.abs(dx) : Math.abs(dy)
      const alongSibling = isLR.value ? Math.abs(dy) : Math.abs(dx)
      if (alongGeneration > alongSibling) {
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
      dragState.currentSvgX = svgPos.x - cardW.value / 2
      dragState.currentSvgY = svgPos.y - cardH.value / 2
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
  const draggedCoord = isLR.value ? drag.currentSvgY : drag.currentSvgX
  const siblingCoords = []
  for (const sid of siblingIds) {
    if (sid === drag.personId) {
      siblingCoords.push({ personId: sid, coord: draggedCoord })
    } else {
      const unitId = layout.value.personToUnit.get(sid)
      const pos = unitId ? layout.value.positions.get(unitId) : undefined
      if (pos) {
        siblingCoords.push({ personId: sid, coord: isLR.value ? pos.y : pos.x })
      }
    }
  }
  siblingCoords.sort((a, b) => a.coord - b.coord)
  const newOrder = siblingCoords.map((s) => s.personId)
  skipAnchor = true
  if (drag.parentUnitId === ROOTS_KEY) {
    setSiblingOrder(ROOTS_KEY, newOrder)
  } else {
    const parentUnit = layout.value.units.get(drag.parentUnitId)
    if (parentUnit) setSiblingOrder(parentUnit.personId, newOrder)
  }
}

function commitGenerationDrag(drag) {
  const stride = (isLR.value ? cardW.value : cardH.value) + V_GAP
  const draggedCenter = isLR.value
    ? drag.currentSvgX + cardW.value / 2
    : drag.currentSvgY + cardH.value / 2
  const newGen = Math.round(draggedCenter / stride)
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
      const alongGeneration = isLR.value ? Math.abs(dx) : Math.abs(dy)
      const alongSibling = isLR.value ? Math.abs(dy) : Math.abs(dx)
      if (alongGeneration > alongSibling) {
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
      dragState.currentSvgX = svgPos.x - cardW.value / 2
      dragState.currentSvgY = svgPos.y - cardH.value / 2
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

function handleGlobalMouseUp() {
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
      const orderedIds = unitPersonIds(unit)
      for (let i = 0; i < orderedIds.length - 1; i++) {
        if (isLR.value) {
          const x = pos.x + cardW.value / 2
          const y1 = pos.y + (i + 1) * cardH.value + i * COUPLE_GAP
          lines.push({ key: `couple-${unit.id}-${i}`, x1: x, y1, x2: x, y2: y1 + COUPLE_GAP })
        } else {
          const x1 = pos.x + (i + 1) * cardW.value + i * COUPLE_GAP
          const y1 = pos.y + cardH.value / 2
          lines.push({ key: `couple-${unit.id}-${i}`, x1, y1, x2: x1 + COUPLE_GAP, y2: y1 })
        }
      }
    }
  })
  return lines
})

const treeLines = computed(() => {
  const lines = []
  if (zupu.layoutMode === 'dag') return lines
  const lr = isLR.value
  layout.value.units.forEach((unit) => {
    const pos = layout.value.positions.get(unit.id)
    if (!pos) return
    if (unit.collapsed || unit.childrenUnitIds.length === 0) return
    const ext = unitExtent(unit)
    const midOffset = (V_GAP + 20) / 2

    const parentPerson = zupu.persons[unit.personId]
    const parentChildrenSet = new Set()
    if (parentPerson) for (const cid of parentPerson.childrenIds) parentChildrenSet.add(cid)
    for (const sid of unit.spouseIds) {
      const sp = zupu.persons[sid]
      if (sp) for (const cid of sp.childrenIds) parentChildrenSet.add(cid)
    }

    const parentCenterX = pos.x + ext.w / 2
    const parentCenterY = pos.y + ext.h / 2
    const parentBottomY = pos.y + cardH.value
    const parentRightX = pos.x + cardW.value
    const midY = parentBottomY + midOffset
    const midX = parentRightX + midOffset

    const childCoords = []
    const childLines = []
    for (const childUnitId of unit.childrenUnitIds) {
      const childPos = layout.value.positions.get(childUnitId)
      const childUnit = layout.value.units.get(childUnitId)
      if (!childPos || !childUnit) continue
      const orderedChildIds = unitPersonIds(childUnit)
      const matchingChildPersonIds = orderedChildIds.filter((pid) =>
        parentChildrenSet.has(pid),
      )
      if (matchingChildPersonIds.length === 0) {
        matchingChildPersonIds.push(childUnit.personId)
      }
      for (const childPersonId of matchingChildPersonIds) {
        const childIdx = Math.max(0, orderedChildIds.indexOf(childPersonId))
        const off = personOffset(childIdx)
        if (lr) {
          const childCenterY = childPos.y + off.y + cardH.value / 2
          childCoords.push(childCenterY)
          childLines.push({
            key: `child-up-${childUnitId}-${childPersonId}`,
            x1: midX,
            y1: childCenterY,
            x2: childPos.x,
            y2: childCenterY,
          })
        } else {
          const childCenterX = childPos.x + off.x + cardW.value / 2
          childCoords.push(childCenterX)
          childLines.push({
            key: `child-up-${childUnitId}-${childPersonId}`,
            x1: childCenterX,
            y1: midY,
            x2: childCenterX,
            y2: childPos.y,
          })
        }
      }
    }

    if (childCoords.length > 0) {
      if (lr) {
        lines.push({
          key: `parent-down-${unit.id}`,
          x1: parentRightX,
          y1: parentCenterY,
          x2: midX,
          y2: parentCenterY,
        })
        lines.push(...childLines)
        const allY = [parentCenterY, ...childCoords]
        const minY = Math.min(...allY)
        const maxY = Math.max(...allY)
        if (minY !== maxY) {
          lines.push({ key: `hline-${unit.id}`, x1: midX, y1: minY, x2: midX, y2: maxY })
        }
      } else {
        lines.push({
          key: `parent-down-${unit.id}`,
          x1: parentCenterX,
          y1: parentBottomY,
          x2: parentCenterX,
          y2: midY,
        })
        lines.push(...childLines)
        const allX = [parentCenterX, ...childCoords]
        const minX = Math.min(...allX)
        const maxX = Math.max(...allX)
        if (minX !== maxX) {
          lines.push({ key: `hline-${unit.id}`, x1: minX, y1: midY, x2: maxX, y2: midY })
        }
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
    const parentExt = unitExtent(parentUnit)
    const childPerson = zupu.persons[link.childPersonId]
    let childIdx = 0
    if (childPerson) {
      const orderedIds = unitPersonIds(childUnit)
      childIdx = Math.max(0, orderedIds.indexOf(link.childPersonId))
    }
    const childOff = personOffset(childIdx)
    if (isLR.value) {
      const parentRightX = parentPos.x + cardW.value
      const parentCenterY = parentPos.y + parentExt.h / 2
      const childLeftX = childPos.x
      const childCenterY = childPos.y + childOff.y + cardH.value / 2
      const bendX = parentRightX + 15
      lines.push({
        key: `cross-${link.parentUnitId}-${link.childPersonId}`,
        points: `${parentRightX},${parentCenterY} ${bendX},${parentCenterY} ${bendX},${childCenterY} ${childLeftX},${childCenterY}`,
      })
    } else {
      const parentCenterX = parentPos.x + parentExt.w / 2
      const parentBottomY = parentPos.y + cardH.value
      const childTopX = childPos.x + childOff.x + cardW.value / 2
      const childTopY = childPos.y
      const bendY = parentBottomY + 15
      lines.push({
        key: `cross-${link.parentUnitId}-${link.childPersonId}`,
        points: `${parentCenterX},${parentBottomY} ${parentCenterX},${bendY} ${childTopX},${bendY} ${childTopX},${childTopY}`,
      })
    }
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
    const aIdx = aUnitData ? unitPersonIds(aUnitData).indexOf(aId) : 0
    const bIdx = bUnitData ? unitPersonIds(bUnitData).indexOf(bId) : 0
    const aOff = personOffset(Math.max(0, aIdx))
    const bOff = personOffset(Math.max(0, bIdx))
    const ax = aPos.x + aOff.x + cardW.value / 2
    const ay = aPos.y + aOff.y + cardH.value / 2
    const bx = bPos.x + bOff.x + cardW.value / 2
    const by = bPos.y + bOff.y + cardH.value / 2
    lines.push({ key: `path-hl-${i}`, x1: ax, y1: ay, x2: bx, y2: by })
  }
  return lines
})

const dagEdges = computed(() => {
  if (zupu.layoutMode !== 'dag') return []
  const edges = []
  const seen = new Set()
  const personsObj = zupu.persons
  const lr = isLR.value
  const w = cardW.value
  const h = cardH.value

  // 对每个子女：同一父母家庭单元的双亲只画一条线（从夫妻单元中线引出），
  // 避免父母各自连线导致必然交叉；与布局优化的交叉计算口径一致。
  layout.value.units.forEach((childUnit) => {
    const childPos = layout.value.positions.get(childUnit.id)
    if (!childPos) return
    const childOrdered = unitPersonIds(childUnit)
    childOrdered.forEach((cid, childIdx) => {
      const child = personsObj[cid]
      if (!child) return
      const childOff = personOffset(childIdx)
      const childAnchorX = childPos.x + childOff.x + (lr ? 0 : w / 2)
      const childAnchorY = childPos.y + childOff.y + (lr ? h / 2 : 0)
      const parentsByUnit = new Map()
      for (const parId of child.parentIds) {
        if (!personsObj[parId]) continue
        const puId = layout.value.personToUnit.get(parId)
        if (!puId || puId === childUnit.id) continue
        const pu = layout.value.units.get(puId)
        const ppos = layout.value.positions.get(puId)
        if (!pu || !ppos) continue
        if (!parentsByUnit.has(puId)) {
          parentsByUnit.set(puId, { unit: pu, pos: ppos, parents: [] })
        }
        parentsByUnit.get(puId).parents.push(parId)
      }
      parentsByUnit.forEach(({ unit: pu, pos: ppos, parents }) => {
        const key = `${pu.id}->${cid}`
        if (seen.has(key)) return
        seen.add(key)
        const pExt = unitExtent(pu)
        let pAnchorX
        let pAnchorY
        if (parents.length >= 2) {
          pAnchorX = ppos.x + pExt.w / 2
          pAnchorY = ppos.y + pExt.h / 2
        } else {
          const pIdx = Math.max(0, unitPersonIds(pu).indexOf(parents[0]))
          const pOff = personOffset(pIdx)
          pAnchorX = ppos.x + pOff.x + w / 2
          pAnchorY = ppos.y + pOff.y + h / 2
        }
        if (lr) {
          const startX = ppos.x + w
          const startY = pAnchorY
          const ctrlX = startX + Math.max(24, (childAnchorX - startX) / 2)
          edges.push({
            key,
            d: `M ${startX} ${startY} C ${ctrlX} ${startY}, ${ctrlX} ${childAnchorY}, ${childAnchorX} ${childAnchorY}`,
          })
        } else {
          const startX = pAnchorX
          const startY = ppos.y + h
          const ctrlY = startY + Math.max(24, (childAnchorY - startY) / 2)
          edges.push({
            key,
            d: `M ${startX} ${startY} C ${startX} ${ctrlY}, ${childAnchorX} ${ctrlY}, ${childAnchorX} ${childAnchorY}`,
          })
        }
      })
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
    const orderedIds = unitPersonIds(unit)
    orderedIds.forEach((pid, idx) => {
      const person = zupu.persons[pid]
      if (!person) return
      const off = personOffset(idx)
      items.push({
        person,
        x: pos.x + off.x,
        y: pos.y + off.y,
        horizontal: isLR.value,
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
        relationLabel: relationTargetId.value
          ? relationLabels.value[person.id] || ''
          : '',
        isRelationSelf: relationTargetId.value === person.id,
      })
    })
  })
  return items
})

const generationGuide = computed(() => {
  const drag = dragRender.value
  if (!drag?.isDragging || drag.mode !== 'generation-drag') return null
  if (isLR.value) {
    const colWidth = cardW.value + V_GAP
    const draggedCenterX = drag.currentSvgX + cardW.value / 2
    const targetGen = Math.round(draggedCenterX / colWidth)
    const targetX = targetGen * colWidth
    let minY = -200
    let maxY = 1000
    for (const pos of layout.value.positions.values()) {
      minY = Math.min(minY, pos.y - 50)
      maxY = Math.max(maxY, pos.y + cardH.value + 50)
    }
    return {
      targetGen,
      x: targetX - 5,
      y: minY,
      width: cardW.value + 10,
      height: maxY - minY,
      labelX: targetX + cardW.value + 10,
      labelY: minY + 14,
    }
  }
  const rowHeight = cardH.value + V_GAP
  const draggedCenterY = drag.currentSvgY + cardH.value / 2
  const targetGen = Math.round(draggedCenterY / rowHeight)
  const targetY = targetGen * rowHeight
  let minX = -200
  let maxX = 1000
  for (const pos of layout.value.positions.values()) {
    minX = Math.min(minX, pos.x - 50)
    maxX = Math.max(maxX, pos.x + cardW.value + 50)
  }
  return {
    targetGen,
    x: minX,
    y: targetY - 5,
    width: maxX - minX,
    height: cardH.value + 10,
    labelX: minX + 8,
    labelY: targetY + cardH.value / 2 + 4,
  }
})

const dragGhost = computed(() => {
  const drag = dragRender.value
  if (!drag?.isDragging) return null
  const person = zupu.persons[drag.personId]
  if (!person) return null
  const chars = [...person.name]
  const glyphs = chars.map((char, i) =>
    isLR.value
      ? {
          char,
          x: cardW.value / 2 + (i - (chars.length - 1) / 2) * 16,
          y: cardH.value / 2 + 5,
        }
      : { char, x: cardW.value / 2, y: 16 + i * 17 },
  )
  return {
    person,
    chars,
    glyphs,
    genderClass:
      person.gender === 'male' ? 'male' : person.gender === 'female' ? 'female' : '',
  }
})

function onShowFamilyIntro(id) {
  setFamilyIntroPersonId(id)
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
  window.addEventListener('mouseup', handleGlobalMouseUp)
  if (typeof ResizeObserver !== 'undefined' && svgRef.value) {
    resizeObserver = new ResizeObserver(handleViewportResize)
    resizeObserver.observe(svgRef.value)
  } else {
    window.addEventListener('resize', handleViewportResize)
  }
})

onBeforeUnmount(() => {
  svgRef.value?.removeEventListener('wheel', handleWheel)
  window.removeEventListener('mouseup', handleGlobalMouseUp)
  window.removeEventListener('resize', handleViewportResize)
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div class="family-tree-container">
    <div
      v-if="zupu.hydrated && Object.keys(zupu.persons).length === 0"
      class="family-tree-empty-hint"
    >
      暂无族谱数据{{ canEditZupu ? '，点击「+ 新建人物」添加' : '' }}
    </div>

    <svg
      ref="svgRef"
      class="family-tree-svg"
      :class="{
        'is-dragging': dragRender?.isDragging,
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
        <g v-if="!cytoGraph">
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
          @show-family-intro="onShowFamilyIntro"
        />

        <g v-if="generationGuide" class="generation-guide">
          <rect
            :x="generationGuide.x"
            :y="generationGuide.y"
            :width="generationGuide.width"
            :height="generationGuide.height"
            rx="4"
          />
          <text
            :x="generationGuide.labelX"
            :y="generationGuide.labelY"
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
            :cx="cardW / 2"
            :cy="cardH / 2"
            :rx="cardW / 2"
            :ry="cardH / 2"
            class="card-bg"
          />
          <polygon
            v-else-if="dragGhost.genderClass === 'female'"
            :points="octagonPoints"
            class="card-bg"
          />
          <rect
            v-else
            :width="cardW"
            :height="cardH"
            rx="8"
            ry="8"
            class="card-bg"
          />
          <text
            v-for="(glyph, i) in dragGhost.glyphs"
            :key="i"
            :x="glyph.x"
            :y="glyph.y"
            text-anchor="middle"
            class="card-name"
          >{{ glyph.char }}</text>
        </g>
        </g>

        <g v-else class="cyto-graph">
          <line
            v-for="e in cytoEdges"
            :key="e.key"
            :x1="e.x1"
            :y1="e.y1"
            :x2="e.x2"
            :y2="e.y2"
            class="cyto-edge"
            :class="e.kind"
            :marker-end="e.kind === 'parent' ? 'url(#zupu-arrow)' : undefined"
          />
          <g
            v-for="node in cytoGraph.nodes"
            :key="node.id"
            class="cyto-node person-card"
            :class="[
              node.person.gender === 'male'
                ? 'male'
                : node.person.gender === 'female'
                  ? 'female'
                  : '',
              {
                selected: zupu.selectedPersonId === node.id,
              },
            ]"
            :transform="`translate(${node.x}, ${node.y})`"
            @click.stop="onCytoNodeClick(node)"
          >
            <title>{{ node.person.name }}（{{ node.degree }} 条关系线）</title>
            <circle
              v-if="node.person.gender === 'male'"
              :r="node.r"
              class="card-bg"
            />
            <polygon
              v-else-if="node.person.gender === 'female'"
              :points="cytoOctagonPoints(node.r)"
              class="card-bg"
            />
            <rect
              v-else
              :x="-node.r"
              :y="-node.r"
              :width="node.r * 2"
              :height="node.r * 2"
              :rx="node.r * 0.3"
              :ry="node.r * 0.3"
              class="card-bg"
            />
            <text
              y="4"
              text-anchor="middle"
              class="card-name cyto-node-name"
              :style="{ fontSize: cytoNodeFont(node.r) + 'px' }"
            >{{ node.person.name }}</text>
          </g>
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
  </div>
</template>
