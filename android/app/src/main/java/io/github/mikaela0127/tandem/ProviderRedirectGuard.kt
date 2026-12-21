package io.github.mikaela0127.tandem

import java.io.IOException
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.Response

// Redirect guard for translation provider requests (translation design, section 12).
//
// OkHttp follows redirects itself. On a redirect to another host it keeps every header
// except Authorization, and on a 307/308 it sends the body again, so a key in a custom
// header (x-api-key, Ocp-Apim-Subscription-Key) or in the body (NiuTrans) would reach
// the new host. Provider requests carry HEADER, set by guardedFetch in
// main/translation/providers/http.ts. For those requests only, a redirect that leaves
// the origin (scheme, host and port) of the first request is not followed: its
// Location header is removed, so OkHttp hands the 3xx itself to the app, which refuses
// it. AO3 pages rely on redirects and never carry the header. The header itself is
// removed before each request goes out.
class ProviderRedirectGuard : Interceptor {
  override fun intercept(chain: Interceptor.Chain): Response {
    val first = chain.call().request()
    val request = chain.request()
    if (first.header(HEADER) == null) return chain.proceed(request)
    // A follow-up to another origin cannot happen (its Location is removed below);
    // refuse it all the same rather than send anything there.
    if (!sameOrigin(first.url, request.url)) {
      throw IOException("Refused a provider redirect to another address")
    }
    val response = chain.proceed(request.newBuilder().removeHeader(HEADER).build())
    if (!response.isRedirect) return response
    val target = response.header("Location")?.let { request.url.resolve(it) }
    if (target != null && sameOrigin(first.url, target)) return response
    return response.newBuilder().removeHeader("Location").build()
  }

  companion object {
    const val HEADER = "X-Tandem-Guard"

    fun sameOrigin(a: HttpUrl, b: HttpUrl): Boolean =
        a.scheme == b.scheme && a.host.equals(b.host, ignoreCase = true) && a.port == b.port
  }
}
