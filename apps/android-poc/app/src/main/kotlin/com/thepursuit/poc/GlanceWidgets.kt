package com.thepursuit.poc

/**
 * Data contracts for all 5 native Samsung One UI Jetpack Glance Home-Screen Widgets.
 * Reads purely from Room `widget_snapshots` offline cache — never fabricates or blocks on laptop LAN.
 */
sealed interface PursuitWidgetState {
    data class DailyPursuit4x2(
        val selectedSummary: String,
        val extraDisciplinesBadge: String?,
        val completedCount: Int,
        val plannedCount: Int,
        val progressPct: Int,
        val nextObjective: String,
        val remainingMinutes: Int,
        val isStale: Boolean
    ) : PursuitWidgetState

    data class Attention2x2(
        val phoneMinutesToday: Int,
        val alignedMinutes: Int,
        val distractionMinutes: Int,
        val deltaVsBaselineMinutes: Int?,
        val isStale: Boolean
    ) : PursuitWidgetState

    data class Protection2x2(
        val adultGuardOn: Boolean,
        val focusMode: String?,
        val remainingFocusMinutes: Int
    ) : PursuitWidgetState

    data class QuickActions4x1(
        val actions: List<String> = listOf("start_session", "log_offline", "open_objectives", "open_reflection", "toggle_focus")
    ) : PursuitWidgetState

    data class WeeklyPerformance4x2(
        val score: Double?,
        val rank: String,
        val deltaPct: Double?,
        val missingDaysCount: Int,
        val isStale: Boolean
    ) : PursuitWidgetState
}
