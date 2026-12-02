/**
 * Android WebView host for the bundled browser app. It serves only packaged
 * assets and exposes NeonBridge as the JS-to-native RPC interface. Web camera
 * permission and model-picker results originate here; bridge responses return
 * through dispatchToUi as neon:native-response browser events.
 */
package com.neon.formcoach

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var bridge: NeonBridge
    private var pendingWebPermission: PermissionRequest? = null
    private var pendingModelRequestId: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        // Construct a restricted WebView that can load the app's local HTTPS origin.
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(18, 21, 18)
        window.navigationBarColor = Color.rgb(18, 21, 18)

        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(18, 21, 18))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            setLayerType(WebView.LAYER_TYPE_HARDWARE, null)
        }
        bridge = NeonBridge(this)
        webView.addJavascriptInterface(bridge, "NeonNative")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                // Never serve arbitrary network paths: this wrapper exposes only
                // packaged /assets files from the dedicated appassets host.
                val url = request.url
                if (url.scheme != "https" || url.host != APP_HOST) return notFoundResponse()
                val path = url.path ?: return notFoundResponse()
                if (!path.startsWith("/assets/") || path.contains("..")) return notFoundResponse()
                val assetPath = path.removePrefix("/assets/")
                return try {
                    WebResourceResponse(mimeType(assetPath), textEncoding(assetPath), assets.open(assetPath))
                } catch (_: FileNotFoundException) {
                    notFoundResponse()
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.scheme != "https" || request.url.host != APP_HOST
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // WebView's video permission is granted only after Android camera
                // permission is already present or the user approves the prompt.
                runOnUiThread {
                    if (!request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                        request.deny()
                        return@runOnUiThread
                    }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        pendingWebPermission?.deny()
                        pendingWebPermission = request
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_PERMISSION_REQUEST)
                    }
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (pendingWebPermission === request) pendingWebPermission = null
            }
        }

        setContentView(FrameLayout(this).apply { addView(webView, FrameLayout.LayoutParams(-1, -1)) })
        webView.loadUrl(APP_URL)
    }

    fun launchModelPicker(requestId: String) {
        /** Start Android's document picker and preserve the JS request correlation id. */
        runOnUiThread {
            pendingModelRequestId = requestId
            val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/octet-stream", "application/x-gguf"))
            }
            startActivityForResult(picker, MODEL_PICKER_REQUEST)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        // Return the selected URI to NeonBridge, or reject a dismissed picker.
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != MODEL_PICKER_REQUEST) return
        val requestId = pendingModelRequestId ?: return
        pendingModelRequestId = null
        val uri: Uri? = data?.data
        if (resultCode != RESULT_OK || uri == null) {
            bridge.cancelModelPicker(requestId)
            return
        }
        bridge.importModel(requestId, uri)
    }

    @Deprecated("Permission result is still delivered through Activity for WebView media requests.")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        // Resolve the pending WebView camera request using Android's permission result.
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != CAMERA_PERMISSION_REQUEST) return
        val request = pendingWebPermission
        pendingWebPermission = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request?.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            request?.deny()
        }
    }

    fun dispatchToUi(detail: JSONObject) {
        /** Deliver a correlated native reply on the WebView's UI thread. */
        runOnUiThread {
            if (!isFinishing && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('neon:native-response',{detail:${detail}}));",
                    null,
                )
            }
        }
    }

    @Deprecated("Android routes back gestures here for this single-activity app.")
    override fun onBackPressed() {
        // Let the browser UI close its own modal first; otherwise exit the wrapper.
        if (!::webView.isInitialized) {
            finish()
            return
        }
        webView.evaluateJavascript("window.__neonHandleBack ? window.__neonHandleBack() : false") { handled ->
            if (handled != "true") finish()
        }
    }

    /** Map packaged extension names to MIME types required by WebView resources. */
    private fun mimeType(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html"
        "css" -> "text/css"
        "js", "mjs" -> "application/javascript"
        "json", "map" -> "application/json"
        "wasm" -> "application/wasm"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        else -> "application/octet-stream"
    }

    /** Text assets use UTF-8; binary model/WASM files must remain un-decoded. */
    private fun textEncoding(path: String): String? = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "css", "js", "mjs", "json", "map", "svg" -> "UTF-8"
        else -> null
    }

    /** Return an empty 404 for disallowed or missing packaged paths. */
    private fun notFoundResponse() = WebResourceResponse(
        "text/plain", "UTF-8", 404, "Not Found", emptyMap<String, String>(), ByteArrayInputStream(ByteArray(0)),
    )

    override fun onDestroy() {
        // Stop speech/runtime work and remove the bridge before destroying WebView.
        if (::bridge.isInitialized) bridge.close()
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("NeonNative")
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val APP_HOST = "appassets.androidplatform.net"
        private const val APP_URL = "https://$APP_HOST/assets/www/index.html"
        private const val CAMERA_PERMISSION_REQUEST = 4101
        private const val MODEL_PICKER_REQUEST = 4102
    }
}
