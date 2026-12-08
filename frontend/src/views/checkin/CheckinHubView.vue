<template>
  <section class="checkin-hub" data-testid="checkin-hub">
    <nav class="hub-tabs" role="tablist" aria-label="签到模块视图">
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'recheck'"
        class="hub-tab"
        :class="{ active: tab === 'recheck' }"
        data-testid="hub-tab-recheck"
        @click="tab = 'recheck'"
      >
        漏巡回查 · 核销到场 · 派补巡
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'ledger'"
        class="hub-tab"
        :class="{ active: tab === 'ledger' }"
        data-testid="hub-tab-ledger"
        @click="tab = 'ledger'"
      >
        签到台账（登记 / 状态流转）
      </button>
    </nav>

    <MissedPatrolView v-if="tab === 'recheck'" />
    <WorkbenchView v-else module-key="checkin" />
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import MissedPatrolView from '@/views/missed/MissedPatrolView.vue'

const tab = ref<'recheck' | 'ledger'>('recheck')
</script>

<style scoped>
.hub-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 6px;
  margin-bottom: 14px;
}
.hub-tab {
  min-height: 40px;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 8px;
  padding: 8px 16px;
  font: inherit;
  font-size: 14px;
  color: #344e40;
  cursor: pointer;
}
.hub-tab.active {
  background: #175849;
  color: #fff;
  font-weight: 700;
}
@media (max-width: 720px) {
  .hub-tab { flex: 1 1 auto; font-size: 13px; padding: 8px 10px; }
}
</style>
