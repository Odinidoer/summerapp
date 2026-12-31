<script setup>
import { computed } from 'vue'
import RelationRow from './RelationRow.vue'
import AddRelationRow from './AddRelationRow.vue'
import {
  zupu,
  canEditZupu,
  removeSpecificRelation,
  addRelationToExisting,
  replaceRelation,
  selectPerson,
} from '../../store/zupu'

const props = defineProps({
  personId: { type: String, required: true },
  relationType: { type: String, required: true },
  label: { type: String, required: true },
  currentIds: { type: Array, required: true },
})

const relTypeToAddRelation = {
  parent: 'father',
  child: 'son',
  spouse: 'husband',
}

const currentPersons = computed(() =>
  props.currentIds.map((id) => zupu.persons[id]).filter(Boolean),
)

const excludeIds = computed(() => new Set([props.personId, ...props.currentIds]))

function onRemove(targetId) {
  removeSpecificRelation(props.personId, props.relationType, targetId)
}

function onReplace(oldId, newId) {
  replaceRelation(props.personId, props.relationType, oldId, newId)
}

function onAdd(targetId) {
  addRelationToExisting(props.personId, relTypeToAddRelation[props.relationType], targetId)
}
</script>

<template>
  <div class="relation-editor-group">
    <h4>{{ label }}</h4>
    <RelationRow
      v-for="p in currentPersons"
      :key="p.id"
      :person="p"
      :exclude-ids="excludeIds"
      @remove="onRemove(p.id)"
      @replace="(newId) => onReplace(p.id, newId)"
      @navigate="selectPerson"
    />
    <AddRelationRow
      v-if="canEditZupu"
      :exclude-ids="excludeIds"
      @add="onAdd"
    />
  </div>
</template>
