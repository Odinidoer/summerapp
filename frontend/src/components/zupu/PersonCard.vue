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
  relationLabel: { type: String, default: '' },
  isRelationSelf: { type: Boolean, default: false },
  horizontal: { type: Boolean, default: false },
})

const emit = defineEmits(['add-relation', 'drag-start', 'show-family-intro'])

const { CARD_WIDTH, CARD_HEIGHT } = getLayoutConstants()

// 横向布局（手机竖屏）时卡片也旋转为横版：宽高互换
const cardW = computed(() => (props.horizontal ? CARD_HEIGHT : CARD_WIDTH))
const cardH = computed(() => (props.horizontal ? CARD_WIDTH : CARD_HEIGHT))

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
const cardClasses = computed(() => [
  'person-card',
  genderClass.value,
  deceasedClass.value,
  { selected: isSelectedCard.value },
  { 'drag-source': props.isDragSource },
  pathClass.value,
  dimClass.value,
])

// 展开/收起按钮：纵向布局时在卡片上下，横向布局（手机竖屏）时在卡片左右
const childTogglePos = computed(() =>
  props.horizontal
    ? { x: cardW.value + 10, y: cardH.value / 2 }
    : { x: cardW.value / 2, y: cardH.value + 10 },
)
const parentTogglePos = computed(() =>
  props.horizontal
    ? { x: -10, y: cardH.value / 2 }
    : { x: cardW.value / 2, y: -10 },
)
const childToggleIcon = computed(() =>
  props.horizontal
    ? props.isCollapsed
      ? '▼'
      : '▶'
    : props.isCollapsed
      ? '▶'
      : '▼',
)
const parentToggleIcon = computed(() =>
  props.horizontal
    ? props.isParentCollapsed
      ? '▼'
      : '◀'
    : props.isParentCollapsed
      ? '▶'
      : '▲',
)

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

// 女性卡片为八边棱形：在矩形四角切掉同样大小的直角边
const OCTAGON_CUT = Math.round(Math.min(CARD_WIDTH, CARD_HEIGHT) * 0.24)
const octagonPoints = computed(() => {
  const w = cardW.value
  const h = cardH.value
  const c = OCTAGON_CUT
  return `${c},0 ${w - c},0 ${w},${c} ${w},${h - c} ${w - c},${h} ${c},${h} 0,${h - c} 0,${c}`
})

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

// 横向布局（横版卡片）的文字：姓名横排，下方依次为尊称/字号与性别+生卒年
const horizontalNameY = computed(() => (titleText.value ? 24 : 27))
const horizontalTitleY = 38
const horizontalInfoY = computed(() => (titleText.value ? 52 : 44))
const horizontalInfoText = computed(() =>
  [genderSymbol.value, birthDeathText.value].filter(Boolean).join(' '),
)
function nameCharX(i) {
  const n = nameChars.value.length
  return cardW.value / 2 + (i - (n - 1) / 2) * 16
}

const displayRelationLabel = computed(() => {
  const chars = [...(props.relationLabel || '')]
  if (chars.length > 5) return chars.slice(0, 5).join('') + '…'
  return chars.join('')
})

const relationLabelWidth = computed(() =>
  Math.max(34, [...displayRelationLabel.value].length * 10 + 12),
)

function handleCardClick() {
  if (props.relationMode) {
    pickRelationNode(props.person.id)
  } else {
    selectPerson(props.person.id)
  }
}

function onMouseDown(e) {
  if (props.relationMode) return
  if (!canEditZupu.value) return
  if (e.button !== 0) return
  e.stopPropagation()
  emit('drag-start', props.person.id, e.clientX, e.clientY)
}

function onTouchStart(e) {
  if (props.relationMode) return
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
      :cx="cardW / 2"
      :cy="cardH / 2"
      :rx="cardW / 2"
      :ry="cardH / 2"
      class="card-bg"
      @click="handleCardClick"
      @mousedown="onMouseDown"
      @touchstart="onTouchStart"
    />
    <polygon
      v-else-if="isFemale"
      :points="octagonPoints"
      class="card-bg"
      @click="handleCardClick"
      @mousedown="onMouseDown"
      @touchstart="onTouchStart"
    />
    <rect
      v-else
      :width="cardW"
      :height="cardH"
      rx="8"
      ry="8"
      class="card-bg"
      @click="handleCardClick"
      @mousedown="onMouseDown"
      @touchstart="onTouchStart"
    />

    <template v-if="horizontal">
      <text
        v-for="(char, i) in nameChars"
        :key="i"
        :x="nameCharX(i)"
        :y="horizontalNameY"
        text-anchor="middle"
        class="card-name"
      >{{ char }}</text>

      <text
        v-if="titleText"
        :x="cardW / 2"
        :y="horizontalTitleY"
        text-anchor="middle"
        class="card-title"
      >{{ titleText }}</text>

      <text
        v-if="horizontalInfoText"
        :x="cardW / 2"
        :y="horizontalInfoY"
        text-anchor="middle"
        class="card-info-compact"
      >{{ horizontalInfoText }}</text>
    </template>

    <template v-else>
      <text
        v-for="(char, i) in nameChars"
        :key="i"
        :x="cardW / 2"
        :y="nameStartY + i * nameStepY"
        text-anchor="middle"
        class="card-name"
      >{{ char }}</text>

      <text
        v-if="titleText"
        :x="cardW / 2"
        :y="layoutY.titleY"
        text-anchor="middle"
        class="card-title"
      >{{ titleText }}</text>

      <text
        :x="cardW / 2"
        :y="layoutY.genderTextY"
        text-anchor="middle"
        class="card-info"
      >{{ genderSymbol }}</text>

      <text
        v-if="birthDeathText"
        :x="cardW / 2"
        :y="layoutY.yearY"
        text-anchor="middle"
        class="card-year"
      >{{ birthDeathText }}</text>
    </template>

    <g
      v-if="canEditZupu && !relationMode"
      class="card-add-btn"
      @click.stop="emit('add-relation', person.id)"
    >
      <circle :cx="cardW - 10" cy="10" r="8" />
      <text
        :x="cardW - 10"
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
      <circle :cx="childTogglePos.x" :cy="childTogglePos.y" r="8" />
      <text
        :x="childTogglePos.x"
        :y="childTogglePos.y + 4"
        text-anchor="middle"
        font-size="10"
      >{{ childToggleIcon }}</text>
    </g>

    <g
      v-if="hasParents"
      class="card-collapse-btn"
      @click.stop="toggleParentCollapse(person.id)"
    >
      <circle :cx="parentTogglePos.x" :cy="parentTogglePos.y" r="8" />
      <text
        :x="parentTogglePos.x"
        :y="parentTogglePos.y + 4"
        text-anchor="middle"
        font-size="10"
      >{{ parentToggleIcon }}</text>
    </g>

    <g
      v-if="relationLabel"
      class="card-relation-label"
      :class="{ 'is-self': isRelationSelf }"
      :transform="
        horizontal
          ? `translate(${cardW + 34}, ${cardH / 2})`
          : `translate(${cardW / 2}, ${cardH + 29})`
      "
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
      v-if="person.familyIntro && !relationMode"
      class="card-family-intro-btn"
      @click.stop="emit('show-family-intro', person.id)"
    >
      <circle cx="10" :cy="cardH - 10" r="8" />
      <text
        x="10"
        :y="cardH - 6"
        text-anchor="middle"
        font-size="9"
        fill="white"
      >{{ t('familyIntroBadge') }}</text>
    </g>
  </g>
</template>
