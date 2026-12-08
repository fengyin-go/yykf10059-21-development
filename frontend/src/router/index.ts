import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import PatrolDashboard from '@/views/PatrolDashboard.vue'
import OfflineSyncView from '@/views/OfflineSyncView.vue'
import CheckinHubView from '@/views/checkin/CheckinHubView.vue'
import MissedPatrolView from '@/views/missed/MissedPatrolView.vue'
import MissedSheetView from '@/views/missed/MissedSheetView.vue'
import CheckinDetailView from '@/views/missed/CheckinDetailView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/dashboard', name: 'dashboard', component: PatrolDashboard },
    { path: '/sync', name: 'sync', component: OfflineSyncView },
    // 签到模块：/checkin 为「漏巡回查 + 台账」工作台
    { path: '/checkin', name: 'checkin-hub', component: CheckinHubView },
    // 漏巡核查：班段回查 / 核查单 / 补巡派工
    { path: '/missed-patrol', name: 'missed-patrol', component: MissedPatrolView },
    { path: '/missed-sheet/:sheetId', name: 'missed-sheet', component: MissedSheetView },
    { path: '/checkin-detail/:id', name: 'checkin-detail', component: CheckinDetailView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
