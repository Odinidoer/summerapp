import { computed, reactive } from 'vue'
import { api } from '../api/client'
import { auth } from './auth'
import { importData } from '../zupu/utils/localDb'

export const canEditZupu = computed(() => Boolean(auth.token))

function createPerson(name, gender, birthYear, generation) {
  return {
    id: uuid(),
    name,
    gender,
    birthYear,
    generation: generation ?? 1,
    spouseIds: [],
    childrenIds: [],
    parentIds: [],
    collapsed: false,
  }
}

export function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/** 同步一个人及其配偶、所有后代的代际，保证层级连续 */
function setUnitGeneration(persons, personId, newGeneration, visited = new Set()) {
  if (visited.has(personId)) return
  const person = persons[personId]
  if (!person) return
  visited.add(personId)
  person.generation = newGeneration
  const children = new Set(person.childrenIds)
  for (const spouseId of person.spouseIds) {
    if (visited.has(spouseId)) continue
    const spouse = persons[spouseId]
    if (!spouse) continue
    visited.add(spouseId)
    spouse.generation = newGeneration
    for (const cid of spouse.childrenIds) children.add(cid)
  }
  for (const cid of children) {
    setUnitGeneration(persons, cid, newGeneration + 1, visited)
  }
}

/** 按亲属关系重新推导所有人的代际 */
function normalizeAllGenerations(persons) {
  let changed = false
  const visited = new Set()
  for (const startId of Object.keys(persons)) {
    if (visited.has(startId)) continue
    const comp = []
    const queue = [startId]
    visited.add(startId)
    while (queue.length > 0) {
      const id = queue.shift()
      const p = persons[id]
      if (!p) continue
      comp.push(id)
      for (const nid of [...p.parentIds, ...p.childrenIds, ...p.spouseIds]) {
        if (persons[nid] && !visited.has(nid)) {
          visited.add(nid)
          queue.push(nid)
        }
      }
    }
    if (comp.length === 0) continue

    const roots = comp.filter((id) => persons[id].parentIds.length === 0)
    const pool = roots.length > 0 ? roots : comp
    pool.sort((a, b) => {
      const pa = persons[a]
      const pb = persons[b]
      const ga = pa.generation ?? 1
      const gb = pb.generation ?? 1
      if (ga !== gb) return ga - gb
      const ba = pa.birthYear ?? 9999
      const bb = pb.birthYear ?? 9999
      if (ba !== bb) return ba - bb
      return a < b ? -1 : a > b ? 1 : 0
    })
    const anchor = pool[0]
    const genMap = new Map([[anchor, 1]])
    const walk = [anchor]
    while (walk.length > 0) {
      const id = walk.shift()
      const g = genMap.get(id)
      const p = persons[id]
      if (!p) continue
      const assign = (nid, ng) => {
        if (!persons[nid] || genMap.has(nid)) return
        genMap.set(nid, ng)
        walk.push(nid)
      }
      for (const pid of p.parentIds) assign(pid, g - 1)
      for (const cid of p.childrenIds) assign(cid, g + 1)
      for (const sid of p.spouseIds) assign(sid, g)
    }
    let minGen = Infinity
    for (const g of genMap.values()) {
      if (g < minGen) minGen = g
    }
    for (const [id, g] of genMap) {
      const nextGen = g - minGen + 1
      if (persons[id].generation !== nextGen) {
        persons[id].generation = nextGen
        changed = true
      }
    }
  }
  return changed
}

/** 建立兄弟姐妹关系：共享父母；若双方都无父母则创建一个占位父母 */
function linkAsSiblings(fromId, targetId) {
  const from = zupu.persons[fromId]
  const target = zupu.persons[targetId]
  if (!from || !target || fromId === targetId) return
  let parentIds = [...new Set([...(from.parentIds || []), ...(target.parentIds || [])])].filter(
    (pid) => zupu.persons[pid],
  )
  if (parentIds.length === 0) {
    const parent = createPerson('父母', 'unknown', undefined, (from.generation ?? 1) - 1)
    parent.childrenIds = [fromId, targetId]
    zupu.persons[parent.id] = parent
    parentIds = [parent.id]
  }
  for (const pid of parentIds) {
    const parent = zupu.persons[pid]
    if (!parent) continue
    parent.childrenIds = [...new Set([...(parent.childrenIds || []), fromId, targetId])]
  }
  from.parentIds = [...new Set([...(from.parentIds || []), ...parentIds])]
  target.parentIds = [...new Set([...(target.parentIds || []), ...parentIds])]
}

function bfsShortestPath(persons, startId, endId) {
  if (startId === endId) return [startId]
  const queue = [startId]
  const prev = new Map()
  prev.set(startId, '')
  while (queue.length > 0) {
    const current = queue.shift()
    const person = persons[current]
    if (!person) continue
    const neighbors = [...person.parentIds, ...person.childrenIds, ...person.spouseIds]
    for (const nid of neighbors) {
      if (!persons[nid] || prev.has(nid)) continue
      prev.set(nid, current)
      if (nid === endId) {
        const path = []
        let node = endId
        while (node !== '') {
          path.push(node)
          node = prev.get(node)
        }
        return path.reverse()
      }
      queue.push(nid)
    }
  }
  return null
}

function deriveTreeList(persons, treeNames) {
  const visited = new Set()
  const components = []

  for (const startId of Object.keys(persons)) {
    if (visited.has(startId)) continue
    const queue = [startId]
    const members = []
    while (queue.length > 0) {
      const cur = queue.shift()
      if (visited.has(cur)) continue
      visited.add(cur)
      const p = persons[cur]
      if (!p) continue
      members.push(cur)
      for (const id of p.parentIds) if (!visited.has(id)) queue.push(id)
      for (const id of p.childrenIds) if (!visited.has(id)) queue.push(id)
      for (const id of p.spouseIds) if (!visited.has(id)) queue.push(id)
    }

    let rootName = null
    for (const id of members) {
      const p = persons[id]
      if (p && p.parentIds.length === 0) {
        rootName = p.name
        break
      }
    }
    if (!rootName && members.length > 0) {
      rootName = persons[members[0]]?.name ?? null
    }
    if (rootName) {
      components.push({ rootName, count: members.length })
    }
  }

  return components.map((c) => ({
    name: treeNames[c.rootName] ?? c.rootName,
    id: c.rootName,
    count: c.count,
  }))
}

function findComponentByRootName(persons, rootName) {
  for (const startId of Object.keys(persons)) {
    const visited = new Set()
    const queue = [startId]
    const members = []
    let foundRoot = null
    while (queue.length > 0) {
      const cur = queue.shift()
      if (visited.has(cur)) continue
      visited.add(cur)
      const p = persons[cur]
      if (!p) continue
      members.push(cur)
      if (!foundRoot && p.parentIds.length === 0) foundRoot = p.name
      for (const id of p.parentIds) if (!visited.has(id)) queue.push(id)
      for (const id of p.childrenIds) if (!visited.has(id)) queue.push(id)
      for (const id of p.spouseIds) if (!visited.has(id)) queue.push(id)
    }
    if (foundRoot === rootName) return members
  }
  return []
}

export const zupu = reactive({
  loaded: false,
  loading: false,
  loadError: '',
  saving: false,
  saveError: '',
  lastSavedAt: 0,
  hydrated: false,

  persons: {},
  selectedPersonId: null,
  sidebarOpen: false,
  siblingOrder: {},
  spouseOrder: {},
  anchorPersonId: null,

  availableTrees: [],
  currentTree: null,
  treeNames: {},
  showTreeManager: false,
  recenterToken: 0,
  layoutMode: (() => {
    try {
      const saved = localStorage.getItem('zupu_layout_mode')
      if (saved === 'tree' || saved === 'dag' || saved === 'ring') return saved
    } catch {
      // ignore
    }
    return 'dag'
  })(),

  relationMode: false,
  relationPickedIds: [],
  relationPath: null,

  selectMode: false,
  selectedIds: [],
  moveTargetMode: false,
  familyIntroPersonId: null,
  familyIntroEditMode: false,

  images: {},
})

export function snapshot() {
  return {
    persons: zupu.persons,
    siblingOrder: zupu.siblingOrder,
    spouseOrder: zupu.spouseOrder,
    selectedPersonId: zupu.selectedPersonId,
    currentTree: zupu.currentTree,
    treeNames: zupu.treeNames,
  }
}

export function getImageUrl(imageId) {
  if (!imageId) return null
  return zupu.images[imageId]?.url || null
}

// ---------- 后端持久化 ----------

let saveTimer = null
let savingPromise = null
let dirty = false

function canEdit() {
  return Boolean(auth.token)
}

function persist() {
  if (!canEdit()) return
  dirty = true
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    flushSave()
  }, 350)
}

async function flushSave() {
  if (!canEdit()) return
  if (savingPromise) {
    await savingPromise
  }
  if (!dirty) return
  dirty = false
  zupu.saving = true
  zupu.saveError = ''
  const payload = { data: snapshot() }
  const promise = api
    .put('/api/admin/genealogy', payload)
    .then(() => {
      zupu.lastSavedAt = Date.now()
    })
    .catch((e) => {
      dirty = true
      zupu.saveError = e.message || '保存失败'
    })
    .finally(() => {
      zupu.saving = false
      savingPromise = null
    })
  savingPromise = promise
  await promise
  if (dirty && !saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null
      flushSave()
    }, 350)
  }
}

export async function saveNow() {
  if (!canEdit()) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  dirty = true
  await flushSave()
}

export async function flushPendingSave() {
  if (!canEdit()) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (dirty) await flushSave()
}

export async function loadGenealogy() {
  zupu.loading = true
  zupu.loadError = ''
  try {
    const res = await api.get('/api/genealogy')
    let data
    try {
      data = importData(JSON.stringify(res?.data || {}))
    } catch {
      data = {
        persons: {},
        siblingOrder: {},
        spouseOrder: {},
        selectedPersonId: null,
        currentTree: null,
        treeNames: {},
      }
    }
    zupu.persons = data.persons
    zupu.siblingOrder = data.siblingOrder
    zupu.spouseOrder = data.spouseOrder
    zupu.selectedPersonId = data.selectedPersonId
    zupu.sidebarOpen = false
    zupu.currentTree = data.currentTree
    zupu.treeNames = data.treeNames
    const gensChanged = normalizeAllGenerations(zupu.persons)
    const images = {}
    for (const img of res?.images || []) {
      images[img.id] = img
    }
    zupu.images = images
    zupu.availableTrees = deriveTreeList(data.persons, data.treeNames)
    zupu.showTreeManager = Object.keys(data.persons).length === 0
    zupu.hydrated = true
    zupu.loaded = true
    if (gensChanged) persist()
  } catch (e) {
    zupu.loadError = e.message || '加载族谱失败'
    zupu.hydrated = true
  } finally {
    zupu.loading = false
  }
}

// ---------- 人物与关系操作 ----------

export function addPerson(name, gender, birthYear) {
  if (!canEdit()) return ''
  const person = createPerson(name, gender, birthYear, 1)
  zupu.persons[person.id] = person
  persist()
  return person.id
}

export function removePerson(id) {
  if (!canEdit()) return
  const person = zupu.persons[id]
  if (!person) return
  for (const spouseId of person.spouseIds) {
    const spouse = zupu.persons[spouseId]
    if (spouse) spouse.spouseIds = spouse.spouseIds.filter((s) => s !== id)
  }
  for (const childId of person.childrenIds) {
    const child = zupu.persons[childId]
    if (child) child.parentIds = child.parentIds.filter((p) => p !== id)
  }
  for (const parentId of person.parentIds) {
    const parent = zupu.persons[parentId]
    if (parent) parent.childrenIds = parent.childrenIds.filter((c) => c !== id)
  }
  delete zupu.persons[id]
  deleteImagesForPerson(id)
  if (zupu.selectedPersonId === id) {
    zupu.selectedPersonId = null
    zupu.sidebarOpen = false
  }
  normalizeAllGenerations(zupu.persons)
  persist()
}

export function updatePerson(id, patch) {
  if (!canEdit()) return
  const person = zupu.persons[id]
  if (!person) return
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      delete person[key]
    } else {
      person[key] = value
    }
  }
  persist()
}

export function setGeneration(personId, newGeneration) {
  if (!canEdit()) return
  const person = zupu.persons[personId]
  if (!person) return
  const currentGen = person.generation ?? 1
  if (newGeneration === currentGen) return
  setUnitGeneration(zupu.persons, personId, newGeneration)
  let minGen = Infinity
  for (const p of Object.values(zupu.persons)) {
    if (p.generation < minGen) minGen = p.generation
  }
  if (minGen < 1) {
    const shift = 1 - minGen
    for (const p of Object.values(zupu.persons)) {
      p.generation += shift
    }
  }
  zupu.anchorPersonId = personId
  persist()
}

export function addRelation(fromId, relationType, newName, newGender, newBirthYear, newBirthDate, newIdCard, newPhone) {
  if (!canEdit()) return ''
  const from = zupu.persons[fromId]
  if (!from) return ''
  const fromGen = from.generation ?? 1
  let newGen
  switch (relationType) {
    case 'father':
    case 'mother':
      newGen = fromGen - 1
      break
    case 'son':
    case 'daughter':
      newGen = fromGen + 1
      break
    default:
      newGen = fromGen
  }

  const newPerson = createPerson(newName, newGender, newBirthYear, newGen)
  if (newBirthDate) newPerson.birthDate = newBirthDate
  if (newIdCard) newPerson.idCard = newIdCard
  if (newPhone) newPerson.phone = newPhone
  zupu.persons[newPerson.id] = newPerson

  switch (relationType) {
    case 'father':
    case 'mother':
      from.parentIds = [...from.parentIds, newPerson.id]
      newPerson.childrenIds = [fromId]
      break
    case 'son':
    case 'daughter': {
      from.childrenIds = [...from.childrenIds, newPerson.id]
      newPerson.parentIds = [fromId]
      for (const spouseId of from.spouseIds) {
        const spouse = zupu.persons[spouseId]
        if (spouse) {
          spouse.childrenIds = [...spouse.childrenIds, newPerson.id]
          newPerson.parentIds = [...newPerson.parentIds, spouseId]
        }
      }
      break
    }
    case 'husband':
    case 'wife':
      from.spouseIds = [...from.spouseIds, newPerson.id]
      newPerson.spouseIds = [fromId]
      break
    case 'brother':
    case 'sister': {
      const parentIds = (from.parentIds || []).filter((pid) => zupu.persons[pid])
      if (parentIds.length > 0) {
        newPerson.parentIds = [...parentIds]
        for (const pid of parentIds) {
          const parent = zupu.persons[pid]
          if (parent && !parent.childrenIds.includes(newPerson.id)) {
            parent.childrenIds = [...parent.childrenIds, newPerson.id]
          }
        }
      } else {
        const parent = createPerson('父母', 'unknown', undefined, fromGen - 1)
        parent.childrenIds = [fromId, newPerson.id]
        zupu.persons[parent.id] = parent
        from.parentIds = [...from.parentIds, parent.id]
        newPerson.parentIds = [parent.id]
      }
      break
    }
  }

  normalizeAllGenerations(zupu.persons)
  zupu.anchorPersonId = fromId
  persist()
  return newPerson.id
}

export function addRelationToExisting(fromId, relationType, targetId) {
  if (!canEdit()) return
  const from = zupu.persons[fromId]
  const target = zupu.persons[targetId]
  if (!from || !target) return
  const fromGen = from.generation ?? 1

  switch (relationType) {
    case 'father':
    case 'mother':
      if (!from.parentIds.includes(targetId)) {
        from.parentIds = [...from.parentIds, targetId]
        target.childrenIds = [...target.childrenIds, fromId]
      }
      break
    case 'son':
    case 'daughter':
      if (!from.childrenIds.includes(targetId)) {
        from.childrenIds = [...from.childrenIds, targetId]
        target.parentIds = [...target.parentIds, fromId]
      }
      break
    case 'husband':
    case 'wife':
      if (!from.spouseIds.includes(targetId)) {
        from.spouseIds = [...from.spouseIds, targetId]
        target.spouseIds = [...target.spouseIds, fromId]
      }
      break
    case 'brother':
    case 'sister':
      linkAsSiblings(fromId, targetId)
      break
  }
  normalizeAllGenerations(zupu.persons)
  zupu.anchorPersonId = fromId
  persist()
}

export function removeSpecificRelation(personId, relType, targetId) {
  if (!canEdit()) return
  const person = zupu.persons[personId]
  const target = zupu.persons[targetId]
  if (!person || !target) return
  switch (relType) {
    case 'parent':
      person.parentIds = person.parentIds.filter((id) => id !== targetId)
      target.childrenIds = target.childrenIds.filter((id) => id !== personId)
      break
    case 'child':
      person.childrenIds = person.childrenIds.filter((id) => id !== targetId)
      target.parentIds = target.parentIds.filter((id) => id !== personId)
      break
    case 'spouse':
      person.spouseIds = person.spouseIds.filter((id) => id !== targetId)
      target.spouseIds = target.spouseIds.filter((id) => id !== personId)
      break
  }
  normalizeAllGenerations(zupu.persons)
  zupu.anchorPersonId = personId
  persist()
}

export function replaceRelation(personId, relType, oldTargetId, newTargetId) {
  if (!canEdit()) return
  if (oldTargetId === newTargetId) return
  removeSpecificRelation(personId, relType, oldTargetId)
  const relMap = { parent: 'father', child: 'son', spouse: 'husband' }
  addRelationToExisting(personId, relMap[relType], newTargetId)
}

export function toggleCollapse(id) {
  const person = zupu.persons[id]
  if (!person) return
  const memberIds = [id, ...person.spouseIds].filter((uid) => zupu.persons[uid])
  const primaryId = [...memberIds].sort((a, b) => {
    const pa = zupu.persons[a]
    const pb = zupu.persons[b]
    const ha = pa.parentIds.some((pid) => zupu.persons[pid]) ? 0 : 1
    const hb = pb.parentIds.some((pid) => zupu.persons[pid]) ? 0 : 1
    if (ha !== hb) return ha - hb
    const ga = pa.gender === 'male' ? 0 : pa.gender === 'female' ? 1 : 2
    const gb = pb.gender === 'male' ? 0 : pb.gender === 'female' ? 1 : 2
    if (ga !== gb) return ga - gb
    return a < b ? -1 : a > b ? 1 : 0
  })[0]
  const next = !(zupu.persons[primaryId]?.collapsed ?? person.collapsed)
  for (const uid of memberIds) {
    zupu.persons[uid].collapsed = next
  }
  zupu.anchorPersonId = id
  persist()
}

export function toggleParentCollapse(id) {
  const person = zupu.persons[id]
  if (!person) return
  person.parentCollapsed = !person.parentCollapsed
  zupu.anchorPersonId = id
  persist()
}

export function setSiblingOrder(parentId, orderedChildIds) {
  if (!canEdit()) return
  zupu.siblingOrder[parentId] = orderedChildIds
  persist()
}

export function setSpouseOrder(personId, orderedSpouseIds) {
  if (!canEdit()) return
  zupu.spouseOrder[personId] = orderedSpouseIds
  persist()
}

export function selectPerson(id) {
  zupu.selectedPersonId = id
  zupu.sidebarOpen = Boolean(id)
  persist()
}

export function getPersonById(id) {
  return zupu.persons[id]
}

export function getAllPersons() {
  return Object.values(zupu.persons)
}

function resetInteractionState() {
  zupu.relationMode = false
  zupu.relationPickedIds = []
  zupu.relationPath = null
  zupu.selectMode = false
  zupu.selectedIds = []
  zupu.moveTargetMode = false
  zupu.familyIntroPersonId = null
  zupu.familyIntroEditMode = false
  zupu.anchorPersonId = null
  zupu.sidebarOpen = false
}

export async function reset() {
  if (!canEdit()) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  dirty = false
  try {
    await api.del('/api/admin/genealogy')
  } catch (e) {
    zupu.saveError = e.message || '清空失败'
  }
  zupu.persons = {}
  zupu.selectedPersonId = null
  zupu.siblingOrder = {}
  zupu.spouseOrder = {}
  zupu.currentTree = null
  zupu.treeNames = {}
  zupu.availableTrees = []
  zupu.showTreeManager = false
  zupu.images = {}
  resetInteractionState()
}

export function toggleRelationMode() {
  zupu.relationMode = !zupu.relationMode
  zupu.relationPickedIds = []
  zupu.relationPath = null
}

export function pickRelationNode(id) {
  if (!zupu.relationMode) return
  zupu.relationPickedIds = [id]
  zupu.relationPath = null
}

export function toggleSelectMode() {
  zupu.selectMode = !zupu.selectMode
  zupu.selectedIds = []
  zupu.moveTargetMode = false
  if (!zupu.selectMode) {
    zupu.relationMode = false
    zupu.relationPickedIds = []
    zupu.relationPath = null
  }
}

export function toggleSelectPerson(id) {
  if (!zupu.selectMode) return
  const idx = zupu.selectedIds.indexOf(id)
  zupu.selectedIds =
    idx >= 0 ? zupu.selectedIds.filter((sid) => sid !== id) : [...zupu.selectedIds, id]
}

export function setSelectedIds(ids) {
  zupu.selectedIds = ids
}

export function clearSelection() {
  zupu.selectedIds = []
  zupu.moveTargetMode = false
}

export function removePersons(ids) {
  if (!canEdit()) return
  const idSet = new Set(ids)
  for (const id of ids) {
    const person = zupu.persons[id]
    if (!person) continue
    for (const spouseId of person.spouseIds) {
      const spouse = zupu.persons[spouseId]
      if (spouse) spouse.spouseIds = spouse.spouseIds.filter((s) => s !== id)
    }
    for (const childId of person.childrenIds) {
      const child = zupu.persons[childId]
      if (child) child.parentIds = child.parentIds.filter((p) => p !== id)
    }
    for (const parentId of person.parentIds) {
      const parent = zupu.persons[parentId]
      if (parent) parent.childrenIds = parent.childrenIds.filter((c) => c !== id)
    }
    delete zupu.persons[id]
    deleteImagesForPerson(id)
  }
  if (idSet.has(zupu.selectedPersonId)) {
    zupu.selectedPersonId = null
    zupu.sidebarOpen = false
  }
  zupu.selectedIds = []
  zupu.selectMode = false
  zupu.moveTargetMode = false
  normalizeAllGenerations(zupu.persons)
  persist()
}

export function movePersonsToParent(personIds, targetParentId) {
  if (!canEdit()) return
  const targetParent = zupu.persons[targetParentId]
  if (!targetParent) return
  for (const pid of personIds) {
    const person = zupu.persons[pid]
    if (!person || pid === targetParentId) continue
    for (const oldParentId of person.parentIds) {
      const oldParent = zupu.persons[oldParentId]
      if (oldParent) {
        oldParent.childrenIds = oldParent.childrenIds.filter((c) => c !== pid)
      }
    }
    if (!targetParent.childrenIds.includes(pid)) {
      targetParent.childrenIds = [...targetParent.childrenIds, pid]
    }
    person.parentIds = [targetParentId]
  }
  normalizeAllGenerations(zupu.persons)
  zupu.selectedIds = []
  zupu.selectMode = false
  zupu.moveTargetMode = false
  zupu.anchorPersonId = personIds[0] ?? null
  persist()
}

export function setMoveTargetMode(mode) {
  zupu.moveTargetMode = mode
}

/** 自动整理：重新推导代际、清空手动排序并重新居中视图 */
export function autoArrange() {
  if (!canEdit()) return
  normalizeAllGenerations(zupu.persons)
  zupu.siblingOrder = {}
  zupu.spouseOrder = {}
  zupu.anchorPersonId = null
  zupu.recenterToken = (zupu.recenterToken || 0) + 1
  persist()
}

export function setLayoutMode(mode) {
  if (!['dag', 'tree', 'ring'].includes(mode)) return
  zupu.layoutMode = mode
  try {
    localStorage.setItem('zupu_layout_mode', mode)
  } catch {
    // ignore
  }
  zupu.anchorPersonId = null
  zupu.recenterToken = (zupu.recenterToken || 0) + 1
}

export function toggleLayoutMode() {
  setLayoutMode(zupu.layoutMode === 'dag' ? 'tree' : 'dag')
}

export function setFamilyIntroPersonId(id, editMode) {
  zupu.familyIntroPersonId = id
  zupu.familyIntroEditMode = editMode ?? false
}

export function setTreeName(rootName, treeName) {
  if (!canEdit()) return
  zupu.treeNames[rootName] = treeName
  zupu.availableTrees = deriveTreeList(zupu.persons, zupu.treeNames)
  persist()
}

export function fetchTrees() {
  zupu.availableTrees = deriveTreeList(zupu.persons, zupu.treeNames)
}

export function deleteTree(rootName) {
  if (!canEdit()) return
  const memberIds = findComponentByRootName(zupu.persons, rootName)
  if (memberIds.length === 0) return
  for (const id of memberIds) {
    delete zupu.persons[id]
    deleteImagesForPerson(id)
    delete zupu.siblingOrder[id]
    delete zupu.spouseOrder[id]
  }
  delete zupu.treeNames[rootName]
  if (memberIds.includes(zupu.selectedPersonId)) zupu.selectedPersonId = null
  if (zupu.currentTree === rootName) zupu.currentTree = null
  zupu.availableTrees = deriveTreeList(zupu.persons, zupu.treeNames)
  persist()
}

export function setShowTreeManager(show) {
  zupu.showTreeManager = show
}

export function loadTree(nameOrId) {
  if (!nameOrId) {
    zupu.currentTree = null
    zupu.anchorPersonId = null
    zupu.relationMode = false
    zupu.relationPickedIds = []
    zupu.relationPath = null
    persist()
    fetchTrees()
    return
  }
  zupu.currentTree = nameOrId
  zupu.anchorPersonId = null
  zupu.relationMode = false
  zupu.relationPickedIds = []
  zupu.relationPath = null
  persist()
  fetchTrees()
}

export function applyImportedData(data) {
  zupu.persons = data.persons
  zupu.siblingOrder = data.siblingOrder
  zupu.spouseOrder = data.spouseOrder
  zupu.selectedPersonId = data.selectedPersonId
  zupu.currentTree = null
  zupu.treeNames = data.treeNames
  zupu.hydrated = true
  zupu.showTreeManager = false
  zupu.availableTrees = deriveTreeList(data.persons, data.treeNames)
  resetInteractionState()
}

// ---------- 图片（走后端上传） ----------

export async function saveImage(meta, blob) {
  if (!canEdit()) throw new Error('请先登录管理员账号')
  const form = new FormData()
  const ext = meta.format === 'jpeg' ? 'jpg' : meta.format
  form.append('file', blob, `${meta.id}.${ext}`)
  form.append('person_id', meta.personId)
  form.append('kind', meta.kind)
  form.append('image_id', meta.id)
  const res = await api.postForm('/api/admin/genealogy/images', form)
  zupu.images[res.id] = res
  return res
}

export async function deleteImage(id) {
  if (!canEdit()) return
  try {
    await api.del(`/api/admin/genealogy/images/${encodeURIComponent(id)}`)
  } catch {
    // 忽略删除失败
  }
  delete zupu.images[id]
}

export function deleteImagesForPerson(personId) {
  if (!canEdit()) return
  const ids = Object.values(zupu.images)
    .filter((img) => img.personId === personId)
    .map((img) => img.id)
  for (const id of ids) {
    delete zupu.images[id]
    api.del(`/api/admin/genealogy/images/${encodeURIComponent(id)}`).catch(() => {})
  }
}

export async function clearAllImages() {
  if (!canEdit()) return
  try {
    await api.del('/api/admin/genealogy/images')
  } catch {
    // ignore
  }
  zupu.images = {}
}
