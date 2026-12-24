package ch.tickleaf.app

import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    liftContentAboveKeyboard()
  }

  // Called by Android for Back on the first page, when it does not keep the app itself. Finishing the activity
  // ends the process a moment later, with the activity of someone who reopened the app at once.
  override fun finishAfterTransition() {
    if (!moveTaskToBack(true)) super.finishAfterTransition()
  }

  // Edge-to-edge disables adjustResize, so the WebView keeps its full height under the keyboard.
  private fun liftContentAboveKeyboard() {
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(0, 0, 0, keyboard.bottom)
      if (keyboard.bottom == 0) return@setOnApplyWindowInsetsListener insets

      val navigation = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
      WindowInsetsCompat.Builder(insets)
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        .setInsets(
          WindowInsetsCompat.Type.navigationBars(),
          Insets.of(navigation.left, navigation.top, navigation.right, 0)
        )
        .build()
    }
  }
}
