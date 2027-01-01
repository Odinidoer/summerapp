<script setup>
import { computed } from 'vue'
import { t } from '../../zupu/i18n'
import { getLayoutConstants } from '../../zupu/layout/engine'
import {
  zupu,
  canEditZupu,
  selectPerson,
  toggleCollapse,
  toggleParentCollapse,
  pickRelationNode,
  toggleSelectPerson,
} from '../../store/zupu'

const props = defineProps({
  person: { type: Object, required: true },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
  isSpouse: { type: Boolean, default: false },
  hasChildren: { type: Boolean, default: false },
  isCollapsed: { type: Boolean, default: false },
  hasParents: { type: Boolean, default: false },
  isParentCollapsed: { type: Boolean, default: false },
  isDragSource: { type: Boolean, default: false },
  relationMode: { type: Boolean, default: false },
  hasPath: { type: Boolean, default: false },
  isOnPath: { type: Boolean, default: false },
  isPathEnd: { type: Boolean, default: false },
  selectMode: { type: Boolean, default: false },
  isSelected: { type: Boolean, default: false },
  moveTargetMode: { type: Boolean, default: false },
  relationLabel: { type: String, default: '' },
  isRelationSelf: { type: Boolean, default: false },
})

const emit = defineEmits(['add-relation', 'drag-start', 'move-target-pick', 'show-family-intro'])

const { CARD_WIDTH, CARD_HEIGHT } = getLayoutConstants()

const isSelectedCard = computed(() => zupu.selectedPersonId === props.person.id)
const isMale = computed(() => props.person.gender === 'male')
const isFemale = computed(() => props.person.gender === 'female')
const genderClass = computed(() =>
  props.person.gender === 'male' ? 'male' : props.person.gender === 'female' ? 'female' : '',
)
const deceasedClass = computed(() => (props.person.deathYear ? 'deceased' : ''))
const pathClass = computed(() =>
  props.isOnPath
    ? props.isPathEnd
      ? 'path-end'
      : 'on-path'
    : props.isPathEnd
      ? 'path-end'
      : '',
)
const dimClass = computed(() =>
  props.hasPath && !props.isOnPath && !props.isPathEnd ? 'relation-dim' : '',
)
const selectClass = computed(() =>
  props.selectMode && props.isSelected ? 'batch-selected' : '',
)

const cardClasses = computed(() => [
  'person-card',
  genderClass.value,
  deceasedClass.value,
  { selected: isSelectedCard.value },
  { 'drag-source': props.isDragSource },
  pathClass.value,
  dimClass.value,
  selectClass.value,
])

const genderSymbol = computed(() =>
  props.person.gender === 'male' ? '♂' : props.person.gender === 'female' ? '♀' : '',
)
const nameChars = computed(() => [...props.person.name])
const titleText = computed(() => (props.person.title ? `(${props.person.title})` : ''))
const birthDeathText = computed(() =>
  props.person.birthYear || props.person.deathYear
    ? `${props.person.birthYear ?? '?'}-${props.person.deathYear ?? ''}`
    : '',
)

// 男性卡片为圆形（椭圆），上下两端收窄，姓名行距略微收紧以让文字留在圆形内
const nameStartY = computed(() => (isMale.value ? 15 : 16))
const nameStepY = computed(() => (isMale.value ? 15 : 17))

const layoutY = computed(() => {
  const n = nameChars.value.length
  let cursor = nameStartY.value + n * nameStepY.value + 2
  const titleY = cursor
  if (titleText.value) cursor += 14
  const genderTextY = cursor
  cursor += 14
  const yearY = cursor
  return { titleY, genderTextY, yearY }
})

const displayRelationLabel = computed(() => {
  const chars = [...(props.relationLabel || '')]
  if (chars.length > 5) return chars.slice(0, 5).join('') + '…'
  return chars.join('')
})

const relationLabelWidth = computed(() =>
  Math.max(34, [...displayRelationLabel.value].length * 10 + 12),
)

function handleCardClick() {
  if (props.moveTargetMode) {
    emit('move-target-pick', props.person.id)
    return
  }
  if (props.selectMode) {
    toggleSelectPerson(props.person.id)
    return
  }
  if (props.relationMode) {
    pickRelationNode(props.person.id)
  } else {
    selectPerson(props.person.id)
  }
}

function onMouseDown(e) {
  if (props.selectMode || props.moveTargetMode || props.relationMode) return
  if (!canEditZupu.value) return
  if (e.button !== 0) return
  e.stopPropagation()
  emit('drag-start', props.person.id, e.clientX, e.clientY)
}

function onTouchStart(e) {
  if (props.selectMode || props.moveTargetMode || props.relationMode) return
  if (!canEditZupu.value) return
  if (e.touches.length !== 1) return
  e.stopPropagation()
  const touch = e.touches[0]
  emit('drag-start', props.person.id, touch.clientX, touch.clientY)
}
</script>

<template>
  <g :class="cardClasses" :transform="`translate(${x}, ${y})`">
    <ellipse
      v-if="isMale"
      :cx="CARD_WIDTH / 2"
      :cy="CARD_HEIGHT / 2"
      :rx="CARD_WIDTH / 2"
      :ry="CARD_HEIGHT / 2"
      class="card-bg"
      @click="handleCardClick"
      @mousedown="onMouseDown"
      @touchstart="onTouchStart"
    />
    <rect
      v-else
      :width="CARD_WIDTH"
      :height="CARD_HEIGHT"
      :rx="isFemale ? 0 : 8"
      :ry="isFemale ? 0 : 8"
      class="card-bg"
      @click="handleCardClick"
      @mousedown="onMouseDown"
      @touchstart="onTouchStart"
    />

    <text
      v-for="(char, i) in nameChars"
      :key="i"
      :x="CARD_WIDTH / 2"
      :y="nameStartY + i * nameStepY"
      text-anchor="middle"
      class="card-name"
    >{{ char }}</text>

    <text
      v-if="titleText"
      :x="CARD_WIDTH / 2"
      :y="layoutY.titleY"
      text-anchor="middle"
      class="card-title"
    >{{ titleText }}</text>

    <text
      :x="CARD_WIDTH / 2"
      :y="layoutY.genderTextY"
      text-anchor="middle"
      class="card-info"
    >{{ genderSymbol }}</text>

    <text
      v-if="birthDeathText"
      :x="CARD_WIDTH / 2"
      :y="layoutY.yearY"
      text-anchor="middle"
      class="card-year"
    >{{ birthDeathText }}</text>

    <g v-if="selectMode" class="card-select-check">
      <circle
        cx="14"
        cy="14"
        r="9"
        :class="isSelected ? 'check-circle checked' : 'check-circle'"
      />
      <polyline
        v-if="isSelected"
        points="9,14 12.5,17.5 19,10.5"
        class="check-mark"
      />
    </g>

    <g
      v-if="canEditZupu && !relationMode && !selectMode"
      class="card-add-btn"
      @click.stop="emit('add-relation', person.id)"
    >
      <circle :cx="CARD_WIDTH - 10" cy="10" r="8" />
      <text
        :x="CARD_WIDTH - 10"
        y="14"
        text-anchor="middle"
        font-size="12"
        font-weight="bold"
      >+</text>
    </g>

    <g
      v-if="hasChildren"
      class="card-collapse-btn"
      @click.stop="toggleCollapse(person.id)"
    >
      <circle :cx="CARD_WIDTH / 2" :cy="CARD_HEIGHT + 10" r="8" />
      <text
        :x="CARD_WIDTH / 2"
        :y="CARD_HEIGHT + 14"
        text-anchor="middle"
        font-size="10"
      >{{ isCollapsed ? '▶' : '▼' }}</text>
    </g>

    <g
      v-if="hasParents"
      class="card-collapse-btn"
      @click.stop="toggleParentCollapse(person.id)"
    >
      <circle :cx="CARD_WIDTH / 2" cy="-10" r="8" />
      <text
        :x="CARD_WIDTH / 2"
        y="-6"
        text-anchor="middle"
        font-size="10"
      >{{ isParentCollapsed ? '▶' : '▲' }}</text>
    </g>

    <g
      v-if="relationLabel"
      class="card-relation-label"
      :class="{ 'is-self': isRelationSelf }"
      :transform="`translate(${CARD_WIDTH / 2}, ${CARD_HEIGHT + 29})`"
    >
      <rect
        :x="-relationLabelWidth / 2"
        y="-9"
        :width="relationLabelWidth"
        height="18"
        rx="9"
      />
      <text x="0" y="3.5" text-anchor="middle">{{ displayRelationLabel }}</text>
    </g>

    <g
      v-if="person.familyIntro && !relationMode && !selectMode && !moveTargetMode"
      class="card-family-intro-btn"
      @click.stop="emit('show-family-intro', person.id)"
    >
      <circle cx="10" :cy="CARD_HEIGHT - 10" r="8" />
      <text
        x="10"
        :y="CARD_HEIGHT - 6"
        text-anchor="middle"
        font-size="9"
        fill="white"
      >{{ t('familyIntroBadge') }}</text>
    </g>
  </g>
</template>
