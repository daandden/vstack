<script setup lang="ts">
import type { Question } from "#flow/model.ts";

const { table } = defineProps<{ table: NonNullable<Question["table"]> }>();
</script>

<template>
  <table class="reader-table">
    <caption>{{ table.columns[0] }}</caption>
    <thead><tr><th v-for="(column, index) in table.columns" :key="index" scope="col">{{ column }}</th></tr></thead>
    <tbody>
      <tr v-for="({ cells }, row) in table.rows" :key="row">
        <th scope="row">{{ cells[0] }}</th>
        <template v-for="(cell, index) in cells" :key="index">
          <td v-if="index"><span class="cell-label">{{ table.columns[index] }}</span> <strong>{{ cell }}</strong></td>
        </template>
      </tr>
    </tbody>
  </table>
</template>
