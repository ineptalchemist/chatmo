package space.chatmo;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Locks WebView navigation to the Capacitor app bundle origin (https://localhost
 * by default). Any other http(s), custom-scheme, file or data navigation is
 * consumed instead of loading or launching an external intent. OAuth stays in
 * the system browser / Custom Tabs via @capacitor/browser, never in the WebView.
 */
public class NavigationLockWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;
    private final String appScheme;
    private final String appHost;
    private final int appPort;

    public NavigationLockWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        String appUrl = bridge.getAppUrl();
        if (appUrl == null || appUrl.isEmpty()) {
            appUrl = "https://localhost";
        }
        Uri appUri = Uri.parse(appUrl);
        this.appScheme = appUri.getScheme();
        this.appHost = appUri.getHost();
        this.appPort = effectivePort(appUri);
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request == null ? null : request.getUrl();
        if (!isAppOrigin(url)) {
            return true;
        }
        return bridge.launchIntent(url);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        Uri uri = url == null ? null : Uri.parse(url);
        if (!isAppOrigin(uri)) {
            return true;
        }
        return bridge.launchIntent(uri);
    }

    private boolean isAppOrigin(Uri url) {
        if (url == null || appScheme == null || appHost == null) {
            return false;
        }
        if (!appScheme.equals(url.getScheme()) || !appHost.equals(url.getHost())) {
            return false;
        }
        return appPort == effectivePort(url);
    }

    private static int effectivePort(Uri uri) {
        if (uri.getPort() != -1) {
            return uri.getPort();
        }
        if ("https".equals(uri.getScheme())) {
            return 443;
        }
        if ("http".equals(uri.getScheme())) {
            return 80;
        }
        return -1;
    }
}
