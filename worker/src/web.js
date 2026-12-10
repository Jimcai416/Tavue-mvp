export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404 || !["GET", "HEAD"].includes(request.method)) {
      return response;
    }

    // Real static files (including any association files) win. Unknown legacy
    // navigation paths used to show the scanner, not the new homepage.
    const url = new URL(request.url);
    url.pathname = "/try/";
    return env.ASSETS.fetch(new Request(url, request));
  },
};
