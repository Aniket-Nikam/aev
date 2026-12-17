package com.thepursuit.poc

import java.time.Instant
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/** Fixed Asia/Kolkata (UTC+05:30) boundary calculator independent of laptop connectivity. */
object IstClock {
    private val istOffset = ZoneOffset.ofHoursMinutes(5, 30)
    private val dateFmt = DateTimeFormatter.ISO_LOCAL_DATE

    fun currentDayIst(now: Instant = Instant.now()): String {
        return ZonedDateTime.ofInstant(now, istOffset).format(dateFmt)
    }

    fun isAfterMorningPrompt(now: Instant = Instant.now()): Boolean {
        val z = ZonedDateTime.ofInstant(now, istOffset)
        return z.hour >= 9
    }

    fun isAfterEveningReportCutoff(now: Instant = Instant.now()): Boolean {
        val z = ZonedDateTime.ofInstant(now, istOffset)
        return z.hour > 22 || (z.hour == 22 && z.minute >= 30)
    }
}
