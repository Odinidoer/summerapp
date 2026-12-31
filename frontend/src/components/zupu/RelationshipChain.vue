<script setup>
import { computed, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import { buildChain, computeVisibleChain } from '../../zupu/utils/relationshipChain'

const props = defineProps({
  persons: { type: Object, required: true },
  path: { type: Array, required: true },
})

const collapsedSet = ref(new Set())

watch(
  () => props.path,
  () => {
    collapsedSet.value = new Set()
  },
)

const fullChain = computed(() => buildChain(props.persons, props.path))

const chainWithCollapse = computed(() => {
  if (collapsedSet.value.size === 0) return fullChain.value
  return {
    nodes: fullChain.value.nodes.map((node, idx) => ({
      ...node,
      collapsed: collapsedSet.value.has(idx),
    })),
    edges: fullChain.value.edges,
  }
})

const visible = computed(() => computeVisibleChain(props.persons, chainWithCollapse.value))

function toggleCollapse(nodeIdx) {
  const visibleNode = visible.value.nodes[nodeIdx]
  if (!visibleNode) return
  const originalIdx = fullChain.value.nodes.findIndex(
    (n) =>
      n.label === visibleNode.label &&
      n.personIds.join(',') === visibleNode.personIds.join(','),
  )
  if (originalIdx === -1) return
  const next = new Set(collapsedSet.value)
  if (next.has(originalIdx)) next.delete(originalIdx)
  else next.add(originalIdx)
  collapsedSet.value = next
}

const hasCollapsible = computed(() => fullChain.value.nodes.some((n) => n.collapsible))
const hasCollapsed = computed(() => collapsedSet.value.size > 0)
const collapsibleCount = computed(
  () => fullChain.value.nodes.filter((n) => n.collapsible).length,
)

function expandAll() {
  collapsedSet.value = new Set()
}

function collapseAll() {
  const indices = new Set()
  fullChain.value.nodes.forEach((n, idx) => {
    if (n.collapsible) indices.add(idx)
  })
  collapsedSet.value = indices
}

const renderItems = computed(() => {
  const items = []
  const nodes = visible.value.nodes
  const edges = visible.value.edges
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const edgeBefore = i > 0 ? edges[i - 1] : undefined
    const hasBranch = !!node.branch
    if (hasBranch && edgeBefore) {
      const edgeAfter = i < nodes.length - 1 ? edges[i] : undefined
      items.push({
        type: 'branch',
        key: `branch-${node.personIds.join(',')}-${i}`,
        edgeBefore,
        edgeAfter,
        node,
        branch: node.branch,
        nodeIndex: i,
      })
    } else {
      const prev = nodes[i - 1]
      if (edgeBefore && !(prev && prev.branch)) {
        items.push({
          type: 'edge',
          key: `edge-${i}`,
          label: edgeBefore.label,
        })
      }
      items.push({
        type: 'node',
        key: `${node.personIds.join(',')}-${i}`,
        node,
        nodeIndex: i,
      })
    }
  }
  return items
})
</script>

<template>
  <div v-if="visible.nodes.length > 0" class="relation-chain">
    <div class="relation-chain-path">
      <template v-for="item in renderItems" :key="item.key">
        <span v-if="item.type === 'branch'" class="chain-branch-group">
          <span class="chain-branch-row">
            <span class="chain-edge">
              <span class="chain-edge-label">{{ item.edgeBefore.label }}</span>
              <span class="chain-edge-arrow">→</span>
            </span>
            <span
              class="chain-node"
              :class="{ collapsible: item.node.collapsible }"
              :title="item.node.collapsible ? t('clickToToggle') : undefined"
              @click="item.node.collapsible ? toggleCollapse(item.nodeIndex) : undefined"
            >{{ item.node.label }}</span>
            <span v-if="item.edgeAfter" class="chain-edge">
              <span class="chain-edge-label">{{ item.edgeAfter.label }}</span>
              <span class="chain-edge-arrow">→</span>
            </span>
          </span>
          <span class="chain-branch-row">
            <span class="chain-edge">
              <span class="chain-edge-label">{{ item.branch.edgeBefore }}</span>
              <span class="chain-edge-arrow">→</span>
            </span>
            <span class="chain-node branch-spouse">{{ item.branch.label }}</span>
            <span v-if="item.edgeAfter" class="chain-edge">
              <span class="chain-edge-label">{{ item.branch.edgeAfter }}</span>
              <span class="chain-edge-arrow">→</span>
            </span>
          </span>
        </span>

        <span v-else-if="item.type === 'edge'" class="chain-edge">
          <span class="chain-edge-label">{{ item.label }}</span>
          <span class="chain-edge-arrow">→</span>
        </span>

        <span
          v-else
          class="chain-node"
          :class="{ collapsible: item.node.collapsible }"
          :title="item.node.collapsible ? t('clickToToggle') : undefined"
          @click="item.node.collapsible ? toggleCollapse(item.nodeIndex) : undefined"
        >{{ item.node.label }}</span>
      </template>
    </div>
    <div v-if="hasCollapsible" class="relation-chain-controls">
      <button v-if="hasCollapsed" class="chain-ctrl-btn" @click="expandAll">
        {{ t('expandAll') }}
      </button>
      <button
        v-if="!hasCollapsed && collapsibleCount > 0"
        class="chain-ctrl-btn"
        @click="collapseAll"
      >
        {{ t('collapseMiddle') }}
      </button>
      <button
        v-if="hasCollapsed && collapsedSet.size < collapsibleCount"
        class="chain-ctrl-btn"
        @click="collapseAll"
      >
        {{ t('collapseAll') }}
      </button>
    </div>
  </div>
</template>
