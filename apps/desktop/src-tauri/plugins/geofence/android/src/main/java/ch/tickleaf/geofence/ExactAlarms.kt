package ch.tickleaf.geofence

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.annotation.RequiresApi

object ExactAlarms {
    // Before Android 12, every app may set exact alarms and there is no switch.
    fun hasSwitch(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

    fun isAllowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()

    @RequiresApi(Build.VERSION_CODES.S)
    fun settingsIntent(context: Context): Intent =
        Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
}
