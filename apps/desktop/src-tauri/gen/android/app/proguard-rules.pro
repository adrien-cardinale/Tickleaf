# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
# ML Kit (scanner de QR code) résout ses composants par réflexion ; élagués par R8,
# l'analyse de la première image crash en release (NullPointerException dans analyze).
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_barcode.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_common.** { *; }
-keep class com.google.android.gms.internal.mlkit_common.** { *; }
-keep class com.google.firebase.components.** { *; }

# Jackson lit et écrit ces types de tauri-plugin-notification par réflexion, mais ils n'ont pas l'annotation que
# gardent les règles de Tauri. Élagués par R8, ils ne cassent qu'en release : sans PendingNotification, la liste des
# rappels en attente est illisible. Les autres (pièces jointes, répétitions, canaux) ne servent pas encore à l'app.
-keep class app.tauri.notification.PendingNotification { *; }
-keep class app.tauri.notification.NotificationAttachment { *; }
-keep class app.tauri.notification.DateMatch { *; }
-keep enum app.tauri.notification.NotificationInterval,app.tauri.notification.Importance,app.tauri.notification.Visibility { *; }
